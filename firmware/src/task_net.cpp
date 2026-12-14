// Task_Net: sole owner of Wi-Fi, NTP, espMqttClient (UseInternalTask::NO),
// JSON parsing/serialization, QoS 1 offline FIFO queue, and PDR/RTT test runners.

#include <ArduinoJson.h>
#include <Preferences.h>
#include <WiFi.h>
#include <espMqttClient.h>
#include <time.h>

#include "app_state.h"

#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h"
#endif

namespace {

// Static buffers for espMqttClient (library stores raw pointers, never copies!)
char sDeviceId[16] = "kl-000000";
char sWifiSsid[40] = "";
char sWifiPass[64] = "";
char sMqttHost[64] = "";
char sMqttUser[40] = "";
char sMqttPass[40] = "";
uint16_t sMqttPort = MQTT_PORT;

char sTopicReport[48] = "";
char sTopicPos[48] = "";
char sTopicStatus[48] = "";
char sTopicAlert[48] = "";
char sTopicAck[48] = "";
char sTopicCmd[48] = "";
const char sLwtPayload[] = "{\"v\":1,\"online\":false}";

char sRxBuf[1024];

espMqttClient gMqtt(espMqttClientTypes::UseInternalTask::NO);
kelana::OfflineReportQueue gOfflineQ;

uint32_t gSeqCounter = 0;
uint16_t gInFlightPktId = 0;
uint32_t gInFlightSentMs = 0;
bool gNeedInitialStatus = false;

// Exponential reconnect backoff state
uint32_t gWifiBackoffMs = RECONNECT_BACKOFF_MIN_MS;
uint32_t gNextWifiAttemptMs = 0;
uint32_t gMqttBackoffMs = RECONNECT_BACKOFF_MIN_MS;
uint32_t gNextMqttAttemptMs = 0;

// PDR / RTT test state
enum class TestMode : uint8_t { IDLE, PDR, RTT };
TestMode gTestMode = TestMode::IDLE;
uint16_t gTestRemaining = 0;
uint16_t gTestTotal = 0;
uint32_t gNextTestSendMs = 0;

struct RttEntry {
  uint32_t seq = 0;
  uint32_t sentMs = 0;
  bool used = false;
};
constexpr size_t kRttSlots = 16;
RttEntry gRttSlots[kRttSlots]{};
uint32_t gRttCount = 0;
uint32_t gRttSumMs = 0;
uint32_t gRttMinMs = 0xFFFFFFFFUL;
uint32_t gRttMaxMs = 0;
uint32_t gRttLastSentMs = 0;

uint32_t currentEpochSec() {
  time_t now = time(nullptr);
  return (now >= 1700000000) ? static_cast<uint32_t>(now) : 0;
}

void recordRttSend(uint32_t seq, uint32_t nowMs) {
  for (size_t i = 0; i < kRttSlots; ++i) {
    if (!gRttSlots[i].used) {
      gRttSlots[i] = {seq, nowMs, true};
      return;
    }
  }
  // Overwrite slot 0 if saturated
  gRttSlots[0] = {seq, nowMs, true};
}

bool consumeRttAck(uint32_t seq, uint32_t nowMs, uint32_t& outRttMs) {
  for (size_t i = 0; i < kRttSlots; ++i) {
    if (gRttSlots[i].used && gRttSlots[i].seq == seq) {
      outRttMs = nowMs - gRttSlots[i].sentMs;
      gRttSlots[i].used = false;
      return true;
    }
  }
  return false;
}

void loadConfigFromNvs() {
  Preferences prefs;
  prefs.begin("kelana", true);
  String ssid = prefs.getString("ssid", WIFI_SSID);
  String pass = prefs.getString("pass", WIFI_PASS);
  String host = prefs.getString("host", MQTT_HOST);
  String user = prefs.getString("user", MQTT_USER);
  String mpass = prefs.getString("mpass", MQTT_PASS);
  sMqttPort = prefs.getUShort("port", MQTT_PORT);
  prefs.end();

  strncpy(sWifiSsid, ssid.c_str(), sizeof(sWifiSsid) - 1);
  strncpy(sWifiPass, pass.c_str(), sizeof(sWifiPass) - 1);
  strncpy(sMqttHost, host.c_str(), sizeof(sMqttHost) - 1);
  strncpy(sMqttUser, user.c_str(), sizeof(sMqttUser) - 1);
  strncpy(sMqttPass, mpass.c_str(), sizeof(sMqttPass) - 1);
}

void saveWifiToNvs(const char* ssid, const char* pass) {
  Preferences prefs;
  prefs.begin("kelana", false);
  prefs.putString("ssid", ssid);
  prefs.putString("pass", pass);
  prefs.end();
  strncpy(sWifiSsid, ssid, sizeof(sWifiSsid) - 1);
  sWifiSsid[sizeof(sWifiSsid) - 1] = '\0';
  strncpy(sWifiPass, pass, sizeof(sWifiPass) - 1);
  sWifiPass[sizeof(sWifiPass) - 1] = '\0';
}

void saveMqttToNvs(const char* host, uint16_t port) {
  Preferences prefs;
  prefs.begin("kelana", false);
  prefs.putString("host", host);
  prefs.putUShort("port", port);
  prefs.end();
  strncpy(sMqttHost, host, sizeof(sMqttHost) - 1);
  sMqttHost[sizeof(sMqttHost) - 1] = '\0';
  sMqttPort = port;
}

void saveMqttAuthToNvs(const char* user, const char* pass) {
  Preferences prefs;
  prefs.begin("kelana", false);
  prefs.putString("user", user);
  prefs.putString("mpass", pass);
  prefs.end();
  strncpy(sMqttUser, user, sizeof(sMqttUser) - 1);
  sMqttUser[sizeof(sMqttUser) - 1] = '\0';
  strncpy(sMqttPass, pass, sizeof(sMqttPass) - 1);
  sMqttPass[sizeof(sMqttPass) - 1] = '\0';
}

void buildTopics() {
  uint8_t mac[6]{};
  WiFi.macAddress(mac);
  snprintf(sDeviceId, sizeof(sDeviceId), "kl-%02x%02x%02x", mac[3], mac[4], mac[5]);
  snprintf(sTopicReport, sizeof(sTopicReport), "kelana/v1/dev/%s/report", sDeviceId);
  snprintf(sTopicPos,    sizeof(sTopicPos),    "kelana/v1/dev/%s/pos",    sDeviceId);
  snprintf(sTopicStatus, sizeof(sTopicStatus), "kelana/v1/dev/%s/status", sDeviceId);
  snprintf(sTopicAlert,  sizeof(sTopicAlert),  "kelana/v1/dev/%s/alert",  sDeviceId);
  snprintf(sTopicAck,    sizeof(sTopicAck),    "kelana/v1/dev/%s/ack",    sDeviceId);
  snprintf(sTopicCmd,    sizeof(sTopicCmd),    "kelana/v1/dev/%s/cmd",    sDeviceId);
}

void configureMqttClient() {
  gMqtt.setClientId(sDeviceId);
  gMqtt.setKeepAlive(MQTT_KEEPALIVE_S);
  gMqtt.setCleanSession(true);
  gMqtt.setServer(sMqttHost, sMqttPort);
  gMqtt.setWill(sTopicStatus, 1, true, sLwtPayload);
  if (sMqttUser[0] != '\0') {
    gMqtt.setCredentials(sMqttUser, sMqttPass);
  } else {
    gMqtt.setCredentials(nullptr, nullptr);
  }
}

void publishStatus(const PosSnapshot& pos, uint32_t nowMs) {
  if (!gMqtt.connected()) return;
  char payload[220];
  snprintf(payload, sizeof(payload),
           "{\"v\":1,\"online\":true,\"rssi\":%d,\"fw\":\"%s\",\"q\":%u,\"dropped\":%u,\"sat\":%u,\"sim\":%s,\"up\":%lu}",
           WiFi.RSSI(), KELANA_FW_VERSION,
           static_cast<unsigned>(gOfflineQ.size()),
           static_cast<unsigned>(gOfflineQ.dropped()),
           static_cast<unsigned>(pos.sat),
           pos.sim ? "true" : "false",
           static_cast<unsigned long>(nowMs));
  gMqtt.publish(sTopicStatus, 1, true, payload);
}

void publishPos(const PosSnapshot& pos, uint32_t nowMs) {
  if (!gMqtt.connected()) return;
  char hdgBuf[16];
  if (pos.hasHdg) {
    snprintf(hdgBuf, sizeof(hdgBuf), "%.1f", pos.hdg);
  } else {
    strcpy(hdgBuf, "null");
  }
  char payload[240];
  snprintf(payload, sizeof(payload),
           "{\"v\":1,\"id\":\"%s\",\"lat\":%.6f,\"lon\":%.6f,\"hdg\":%s,\"spd\":%.1f,\"fix\":%s,\"sim\":%s,\"ts\":%lu,\"up\":%lu}",
           sDeviceId, pos.lat, pos.lon, hdgBuf, pos.spd,
           pos.fix ? "true" : "false",
           pos.sim ? "true" : "false",
           static_cast<unsigned long>(currentEpochSec()),
           static_cast<unsigned long>(nowMs));
  gMqtt.publish(sTopicPos, 0, false, payload);
}

void trySendNextReport(uint32_t nowMs) {
  if (!gMqtt.connected() || gInFlightPktId != 0 || gOfflineQ.empty()) return;
  kelana::ReportItem* item = gOfflineQ.peek();
  if (!item) return;

  char hdgBuf[16];
  if (item->hasHdg) {
    snprintf(hdgBuf, sizeof(hdgBuf), "%.1f", item->hdg);
  } else {
    strcpy(hdgBuf, "null");
  }
  char payload[280];
  snprintf(payload, sizeof(payload),
           "{\"v\":1,\"id\":\"%s\",\"seq\":%lu,\"type\":\"%s\",\"lat\":%.6f,\"lon\":%.6f,"
           "\"hdg\":%s,\"spd\":%.1f,\"rain\":%s,\"sim\":%s,\"q\":%s,\"ts\":%lu,\"up\":%lu}",
           sDeviceId, static_cast<unsigned long>(item->seq), kelana::reportTypeStr(item->type),
           item->lat, item->lon, hdgBuf, item->spd,
           item->rain ? "true" : "false",
           item->sim ? "true" : "false",
           item->queued ? "true" : "false",
           static_cast<unsigned long>(item->ts),
           static_cast<unsigned long>(item->upMs));

  uint16_t pid = gMqtt.publish(sTopicReport, 1, false, payload);
  if (pid != 0) {
    gInFlightPktId = pid;
    gInFlightSentMs = nowMs;
    if (item->type == kelana::ReportType::TEST && gTestMode == TestMode::RTT) {
      recordRttSend(item->seq, nowMs);
      gRttLastSentMs = nowMs;
    }
    gApp.logPrintf("[NET] TX report seq=%lu type=%s q=%d (pkt=%u)\n",
                   static_cast<unsigned long>(item->seq),
                   kelana::reportTypeStr(item->type),
                   item->queued ? 1 : 0, pid);
  }
}

void handleIncomingJson(const char* topic, const char* jsonStr, uint32_t nowMs) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, jsonStr);
  if (err) {
    gApp.logPrintf("[NET] Bad JSON on %s: %s\n", topic, err.c_str());
    return;
  }

  if (strcmp(topic, sTopicAlert) == 0) {
    const char* st = doc["state"] | "";
    kelana::AlertState parsed = kelana::parseAlertState(st);
    if (parsed == kelana::AlertState::NONE) return;

    AlertSnapshot a{};
    a.state = parsed;
    strncpy(a.hid, doc["hid"] | "", sizeof(a.hid) - 1);
    strncpy(a.type, doc["type"] | "", sizeof(a.type) - 1);
    strncpy(a.turn, doc["turn"] | "LURUS", sizeof(a.turn) - 1);
    strncpy(a.rleds, doc["rleds"] | "", sizeof(a.rleds) - 1);
    a.devSeg = static_cast<uint8_t>(doc["dev_seg"] | 0);
    a.distM = doc["dist"] | 0;
    a.ageS = doc["age_s"] | 0;
    a.reporters = doc["n"] | 0;
    a.receivedMs = nowMs;
    gApp.writeAlert(a);

    gApp.logPrintf("[ALERT] %s hid=%s type=%s dist=%dm turn=%s seg=%u rleds=%s\n",
                   kelana::alertStateStr(a.state), a.hid[0] ? a.hid : "-",
                   a.type[0] ? a.type : "-", a.distM, a.turn,
                   static_cast<unsigned>(a.devSeg), a.rleds[0] ? a.rleds : "-");
  } else if (strcmp(topic, sTopicAck) == 0) {
    uint32_t seq = doc["seq"] | 0;
    uint32_t rttMs = 0;
    if (consumeRttAck(seq, nowMs, rttMs)) {
      ++gRttCount;
      gRttSumMs += rttMs;
      if (rttMs < gRttMinMs) gRttMinMs = rttMs;
      if (rttMs > gRttMaxMs) gRttMaxMs = rttMs;
      gApp.logPrintf("RTT_CSV,%lu,%lu,%d\n",
                     static_cast<unsigned long>(seq),
                     static_cast<unsigned long>(rttMs),
                     WiFi.RSSI());
    }
  } else if (strcmp(topic, sTopicCmd) == 0) {
    SimCmd sc{};
    bool hasSim = !doc["sim"].isNull();
    sc.flag = doc["sim"] | true;
    sc.speedKmh = doc["speed_kmh"] | SIM_DEFAULT_SPEED_KMH;
    sc.startM = doc["start_m"] | 0.0f;
    sc.loop = doc["loop"] | true;
    const char* trk = doc["track"] | "";
    strncpy(sc.trackName, trk, sizeof(sc.trackName) - 1);

    if (doc["pts"].is<JsonArray>()) {
      JsonArray arr = doc["pts"].as<JsonArray>();
      uint8_t n = 0;
      for (JsonVariant v : arr) {
        if (n >= SIM_MAX_POINTS) break;
        if (v.is<JsonArray>() && v.size() >= 2) {
          sc.pts[n].lat = v[0].as<double>();
          sc.pts[n].lon = v[1].as<double>();
          ++n;
        }
      }
      if (n >= 2) {
        sc.kind = SimCmdKind::SET_TRACK_POINTS;
        sc.numPts = n;
        xQueueSend(gApp.qSimCmd, &sc, pdMS_TO_TICKS(50));
        return;
      }
    }

    if (trk[0] != '\0') {
      sc.kind = SimCmdKind::LOAD_PRESET;
      xQueueSend(gApp.qSimCmd, &sc, pdMS_TO_TICKS(50));
    } else if (hasSim) {
      sc.kind = SimCmdKind::SET_SIM_ENABLED;
      xQueueSend(gApp.qSimCmd, &sc, pdMS_TO_TICKS(50));
    } else if (!doc["speed_kmh"].isNull()) {
      sc.kind = SimCmdKind::SET_SPEED;
      xQueueSend(gApp.qSimCmd, &sc, pdMS_TO_TICKS(50));
    }
  }
}

void onMqttConnect(bool sessionPresent) {
  (void)sessionPresent;
  gMqttBackoffMs = RECONNECT_BACKOFF_MIN_MS;
  gInFlightPktId = 0;
  gNeedInitialStatus = true;

  gMqtt.subscribe(sTopicAlert, 1);
  gMqtt.subscribe(sTopicAck, 0);
  gMqtt.subscribe(sTopicCmd, 1);
  gApp.logPrintf("[NET] MQTT connected to %s:%u as %s (queued=%u)\n",
                 sMqttHost, sMqttPort, sDeviceId, static_cast<unsigned>(gOfflineQ.size()));
}

void onMqttDisconnect(espMqttClientTypes::DisconnectReason reason) {
  gInFlightPktId = 0;
  gOfflineQ.markAllQueued();
  gApp.logPrintf("[NET] MQTT disconnected (%s), queued=%u\n",
                 espMqttClientTypes::disconnectReasonToString(reason),
                 static_cast<unsigned>(gOfflineQ.size()));
}

void onMqttPublishAck(uint16_t packetId) {
  if (packetId != 0 && packetId == gInFlightPktId) {
    gOfflineQ.pop();
    gInFlightPktId = 0;
  }
}

void onMqttMessage(const espMqttClientTypes::MessageProperties& props, const char* topic,
                   const uint8_t* payload, size_t len, size_t index, size_t total) {
  (void)props;
  if (total >= sizeof(sRxBuf)) return;
  if (index + len <= sizeof(sRxBuf) - 1) {
    memcpy(sRxBuf + index, payload, len);
  }
  if (index + len == total) {
    sRxBuf[total] = '\0';
    handleIncomingJson(topic, sRxBuf, millis());
  }
}

}  // namespace

void taskNet(void* param) {
  (void)param;

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(false);
  if (WIFI_SLEEP_DISABLED) {
    WiFi.setSleep(false);
  }

  buildTopics();
  loadConfigFromNvs();

  gMqtt.onConnect(onMqttConnect);
  gMqtt.onDisconnect(onMqttDisconnect);
  gMqtt.onPublish(onMqttPublishAck);
  gMqtt.onMessage(onMqttMessage);
  configureMqttClient();

  gApp.logPrintf("[NET] Device ID: %s | WiFi SSID: '%s' | Broker: %s:%u\n",
                 sDeviceId, sWifiSsid, sMqttHost, sMqttPort);
  gApp.logPrintf("[NET] To change without reflashing: wifi <ssid> <pass> | mqtt <ip> [port]\n");

  bool ntpStarted = false;
  bool wasStandby = false;
  uint32_t lastPosMs = 0;
  uint32_t lastStatusMs = 0;
  uint32_t lastSnapMs = 0;

  for (;;) {
    const uint32_t nowMs = millis();
    const bool inStandby = gApp.isStandby();

    // Soft Standby power management: clean MQTT offline + Wi-Fi radio off
    if (inStandby) {
      if (!wasStandby) {
        wasStandby = true;
        if (gMqtt.connected()) {
          gMqtt.publish(sTopicStatus, 1, true, sLwtPayload);
          for (int k = 0; k < 5; ++k) {
            gMqtt.loop();
            vTaskDelay(pdMS_TO_TICKS(20));
          }
          gMqtt.disconnect(false);
          gMqtt.loop();
        }
        WiFi.disconnect(true);
        WiFi.mode(WIFI_OFF);
        gInFlightPktId = 0;
        gApp.logPrintf("[NET] Soft Standby ON: MQTT offline, Wi-Fi radio OFF\n");

        NetSnapshot ns{};
        ns.wifiConnected = false;
        ns.mqttConnected = false;
        ns.ntpSynced = false;
        ns.rssi = 0;
        ns.queued = static_cast<uint32_t>(gOfflineQ.size());
        ns.dropped = gOfflineQ.dropped();
        strncpy(ns.deviceId, sDeviceId, sizeof(ns.deviceId) - 1);
        strncpy(ns.ssid, sWifiSsid, sizeof(ns.ssid) - 1);
        strncpy(ns.mqttHost, sMqttHost, sizeof(ns.mqttHost) - 1);
        ns.mqttPort = sMqttPort;
        gApp.writeNet(ns);
      }
      vTaskDelay(pdMS_TO_TICKS(100));
      continue;
    } else if (wasStandby) {
      wasStandby = false;
      WiFi.mode(WIFI_STA);
      WiFi.setAutoReconnect(false);
      if (WIFI_SLEEP_DISABLED) {
        WiFi.setSleep(false);
      }
      ntpStarted = false;
      gWifiBackoffMs = RECONNECT_BACKOFF_MIN_MS;
      gNextWifiAttemptMs = nowMs;
      gMqttBackoffMs = RECONNECT_BACKOFF_MIN_MS;
      gNextMqttAttemptMs = nowMs;
      gApp.logPrintf("[NET] Soft Standby OFF: Wi-Fi STA enabled, reconnecting...\n");
    }

    const PosSnapshot pos = gApp.readPos();

    // 1. Handle CLI network commands (Wi-Fi/MQTT reconfig, PDR/RTT tests)
    NetCmd nc{};
    while (xQueueReceive(gApp.qNetCmd, &nc, 0) == pdTRUE) {
      if (nc.kind == NetCmdKind::SET_WIFI) {
        saveWifiToNvs(nc.a, nc.b);
        gApp.logPrintf("[NET] Saved Wi-Fi SSID='%s', reconnecting...\n", sWifiSsid);
        if (gMqtt.connected()) gMqtt.disconnect(true);
        WiFi.disconnect(true);
        gWifiBackoffMs = RECONNECT_BACKOFF_MIN_MS;
        gNextWifiAttemptMs = nowMs;
      } else if (nc.kind == NetCmdKind::SET_MQTT) {
        saveMqttToNvs(nc.a, nc.num);
        gApp.logPrintf("[NET] Saved MQTT broker=%s:%u, reconnecting...\n", sMqttHost, sMqttPort);
        if (gMqtt.connected()) gMqtt.disconnect(true);
        configureMqttClient();
        gMqttBackoffMs = RECONNECT_BACKOFF_MIN_MS;
        gNextMqttAttemptMs = nowMs;
      } else if (nc.kind == NetCmdKind::SET_MQTT_AUTH) {
        saveMqttAuthToNvs(nc.a, nc.b);
        gApp.logPrintf("[NET] Saved MQTT auth (user='%s'), reconnecting...\n",
                       sMqttUser[0] ? sMqttUser : "<anonymous>");
        if (gMqtt.connected()) gMqtt.disconnect(true);
        configureMqttClient();
        gMqttBackoffMs = RECONNECT_BACKOFF_MIN_MS;
        gNextMqttAttemptMs = nowMs;
      } else if (nc.kind == NetCmdKind::START_TEST_PDR) {
        gTestMode = TestMode::PDR;
        gTestTotal = nc.num;
        gTestRemaining = nc.num;
        gNextTestSendMs = nowMs;
        gApp.logPrintf("[TEST] Starting PDR test: %u TEST packets (seq starts at %lu)\n",
                       gTestTotal, static_cast<unsigned long>(gSeqCounter + 1));
      } else if (nc.kind == NetCmdKind::START_TEST_RTT) {
        gTestMode = TestMode::RTT;
        gTestTotal = nc.num;
        gTestRemaining = nc.num;
        gRttCount = 0; gRttSumMs = 0; gRttMinMs = 0xFFFFFFFFUL; gRttMaxMs = 0;
        memset(gRttSlots, 0, sizeof(gRttSlots));
        gNextTestSendMs = nowMs;
        gApp.logPrintf("[TEST] Starting RTT test: %u TEST packets\nRTT_CSV,seq,rtt_ms,rssi\n", gTestTotal);
      }
    }

    // 2. Drain new reports from Task_Sensors into persistent offline FIFO queue
    kelana::ReportItem incoming{};
    while (xQueueReceive(gApp.qReport, &incoming, 0) == pdTRUE) {
      incoming.seq = ++gSeqCounter;
      if (!gMqtt.connected()) {
        incoming.queued = true;
      }
      if (!gOfflineQ.push(incoming)) {
        gApp.logPrintf("[NET] Offline queue full (%u), dropped oldest! total_dropped=%lu\n",
                       QUEUE_MAX, static_cast<unsigned long>(gOfflineQ.dropped()));
        gApp.emitUi(UiEventKind::QUEUE_DROPPED);
      }
    }

    // 3. Wi-Fi reconnect state machine (exponential backoff)
    const bool wifiOk = (WiFi.status() == WL_CONNECTED);
    if (!wifiOk) {
      if (sWifiSsid[0] != '\0' && static_cast<int32_t>(nowMs - gNextWifiAttemptMs) >= 0) {
        gApp.logPrintf("[NET] Connecting Wi-Fi '%s'...\n", sWifiSsid);
        WiFi.begin(sWifiSsid, sWifiPass);
        gNextWifiAttemptMs = nowMs + gWifiBackoffMs;
        gWifiBackoffMs = min<uint32_t>(gWifiBackoffMs * 2, RECONNECT_BACKOFF_MAX_MS);
      }
    } else {
      gWifiBackoffMs = RECONNECT_BACKOFF_MIN_MS;
      if (!ntpStarted) {
        configTime(7 * 3600, 0, NTP_SERVER);
        ntpStarted = true;
        gApp.logPrintf("[NET] Wi-Fi OK IP=%s RSSI=%d dBm\n",
                       WiFi.localIP().toString().c_str(), WiFi.RSSI());
      }

      // 4. MQTT reconnect state machine (exponential backoff)
      if (gMqtt.disconnected() && sMqttHost[0] != '\0' &&
          static_cast<int32_t>(nowMs - gNextMqttAttemptMs) >= 0) {
        gApp.logPrintf("[NET] Connecting MQTT %s:%u...\n", sMqttHost, sMqttPort);
        gMqtt.connect();
        gNextMqttAttemptMs = nowMs + gMqttBackoffMs;
        gMqttBackoffMs = min<uint32_t>(gMqttBackoffMs * 2, RECONNECT_BACKOFF_MAX_MS);
      }
    }

    // 5. Drive espMqttClient state machine inside Task_Net (no hidden 4th task)
    gMqtt.loop();

    // 6. Timeout stuck in-flight QoS 1 publish (retry without popping)
    if (gInFlightPktId != 0 && (nowMs - gInFlightSentMs) > 10000) {
      gApp.logPrintf("[NET] PUBACK timeout pkt=%u, will retry with q=true\n", gInFlightPktId);
      gInFlightPktId = 0;
      gOfflineQ.markAllQueued();
    }

    // 7. Run PDR / RTT generator if active
    if (gTestMode != TestMode::IDLE) {
      if (gTestRemaining > 0 && static_cast<int32_t>(nowMs - gNextTestSendMs) >= 0) {
        kelana::ReportItem t{};
        t.seq = ++gSeqCounter;
        t.type = kelana::ReportType::TEST;
        t.lat = pos.fix ? pos.lat : -7.2575;
        t.lon = pos.fix ? pos.lon : 112.7521;
        t.hdg = pos.hdg;
        t.hasHdg = pos.hasHdg;
        t.spd = pos.spd;
        t.rain = pos.rain;
        t.sim = true;
        t.queued = !gMqtt.connected();
        t.ts = currentEpochSec();
        t.upMs = nowMs;
        gOfflineQ.push(t);
        --gTestRemaining;
        gNextTestSendMs = nowMs + (gTestMode == TestMode::RTT ? 500 : 150);
      } else if (gTestRemaining == 0) {
        if (gTestMode == TestMode::PDR && gOfflineQ.empty() && gInFlightPktId == 0) {
          gApp.logPrintf("[TEST] PDR test finished: %u TEST packets PUBACK'd\n", gTestTotal);
          gTestMode = TestMode::IDLE;
        } else if (gTestMode == TestMode::RTT && gOfflineQ.empty() && gInFlightPktId == 0 &&
                   gRttLastSentMs != 0 && (nowMs - gRttLastSentMs) > 3000) {
          uint32_t avg = gRttCount ? (gRttSumMs / gRttCount) : 0;
          gApp.logPrintf("[TEST] RTT summary: ack=%lu/%u min=%lu avg=%lu max=%lu ms\n",
                         static_cast<unsigned long>(gRttCount), gTestTotal,
                         static_cast<unsigned long>(gRttCount ? gRttMinMs : 0),
                         static_cast<unsigned long>(avg),
                         static_cast<unsigned long>(gRttMaxMs));
          gTestMode = TestMode::IDLE;
        }
      }
    }

    // 8. Periodic status, pos, and queued report publishing
    if (gMqtt.connected()) {
      if (gNeedInitialStatus || (nowMs - lastStatusMs) >= STATUS_INTERVAL_MS) {
        gNeedInitialStatus = false;
        lastStatusMs = nowMs;
        publishStatus(pos, nowMs);
      }

      const uint32_t posInterval =
          (pos.spd >= SPEED_MOVING_KMH) ? POS_INTERVAL_MOVING_MS : POS_INTERVAL_IDLE_MS;
      if ((nowMs - lastPosMs) >= posInterval) {
        lastPosMs = nowMs;
        publishPos(pos, nowMs);
      }

      trySendNextReport(nowMs);
    }

    // 9. Publish NetSnapshot for Task_UI and CLI status
    if ((nowMs - lastSnapMs) >= 250) {
      lastSnapMs = nowMs;
      NetSnapshot ns{};
      ns.wifiConnected = wifiOk;
      ns.mqttConnected = gMqtt.connected();
      ns.ntpSynced = (currentEpochSec() > 0);
      ns.rssi = wifiOk ? WiFi.RSSI() : 0;
      ns.queued = static_cast<uint32_t>(gOfflineQ.size());
      ns.dropped = gOfflineQ.dropped();
      strncpy(ns.deviceId, sDeviceId, sizeof(ns.deviceId) - 1);
      strncpy(ns.ssid, sWifiSsid, sizeof(ns.ssid) - 1);
      strncpy(ns.mqttHost, sMqttHost, sizeof(ns.mqttHost) - 1);
      ns.mqttPort = sMqttPort;
      gApp.writeNet(ns);
    }

    vTaskDelay(pdMS_TO_TICKS(20));
  }
}
