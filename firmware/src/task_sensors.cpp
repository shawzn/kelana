// Task_Sensors: GPS NEO-6M UART2, LM393 rain ADC, 6 physical buttons (D14),
// SIM_MODE polyline runner (supports server cmd.pts), and non-blocking Serial CLI.

#include <TinyGPSPlus.h>
#include <time.h>

#include "app_state.h"

namespace {

struct PhysicalButton {
  uint8_t pin;
  const char* label;
  kelana::ReportType type;
  bool isModeBtn;
  kelana::ButtonDebouncer deb;
};

// Matches final 9x15 PCB hardware layout (Decision D14)
PhysicalButton gButtons[6] = {
    {PIN_BTN_HALANGAN, "INSIDEN/HALANGAN", kelana::ReportType::HALANGAN, false, {}},
    {PIN_BTN_MACET,    "MACET",            kelana::ReportType::MACET,    false, {}},
    {PIN_BTN_GENANGAN, "GENANGAN",         kelana::ReportType::GENANGAN, false, {}},
    {PIN_BTN_HUJAN,    "HUJAN",            kelana::ReportType::HUJAN,    false, {}},
    {PIN_BTN_CLEAR,    "AMAN/CLEAR",       kelana::ReportType::CLEAR,    false, {}},
    {PIN_BTN_MODE,     "MUTE/SIM",         kelana::ReportType::CLEAR,    true,  {}},
};

HardwareSerial gGpsSerial(2);
TinyGPSPlus gGps;
kelana::HeadingTracker gHeading;
kelana::RainTracker gRain;
kelana::ButtonGate gGate;
kelana::SimTrack gSim;

bool gSimEnabled = false;
char gCliBuf[160];
size_t gCliLen = 0;

uint32_t currentEpochSec() {
  time_t now = time(nullptr);
  return (now >= 1700000000) ? static_cast<uint32_t>(now) : 0;
}

void readRainAdc(int& outAvg, int& outSpread) {
  int mn = 4095, mx = 0;
  long sum = 0;
  for (int i = 0; i < RAIN_SAMPLES; ++i) {
    int v = analogRead(PIN_RAIN_AO);
    if (v < mn) mn = v;
    if (v > mx) mx = v;
    sum += v;
  }
  outAvg = static_cast<int>(sum / RAIN_SAMPLES);
  outSpread = mx - mn;
}

void enqueueReport(const kelana::ReportItem& item) {
  if (xQueueSend(gApp.qReport, &item, pdMS_TO_TICKS(50)) != pdTRUE) {
    gApp.logPrintf("[SENS] Report channel busy, dropped %s\n", kelana::reportTypeStr(item.type));
    gApp.emitUi(UiEventKind::REPORT_REJECT);
  }
}

void printHelp() {
  gApp.logPrintf(
      "\n--- KELANA CLI (115200 baud) ---\n"
      "  help                     Show this list\n"
      "  status                   Show network, GPS, rain, alert, heap & stack HWM\n"
      "  wifi <ssid> [pass]       Save Wi-Fi credentials to NVS and reconnect\n"
      "  mqtt <host> [port]       Save MQTT broker host/port to NVS and reconnect\n"
      "  mqttauth <user> <pass>   Save MQTT auth (use 'mqttauth - -' for anonymous)\n"
      "  sim on|off|pause|go      Control SIM_MODE movement (pause = 0 km/h for buttons)\n"
      "  sim speed <kmh>          Set simulated speed\n"
      "  sim autostop on|off      Toggle periodic 8s stops on built-in route\n"
      "  track <name>             Load built-in track (merr_utara|merr_selatan|its_kertajaya)\n"
      "  report <TYPE>            Send report (HALANGAN|INSIDEN|MACET|GENANGAN|HUJAN|CLEAR)\n"
      "  rain                     Print live LM393 rain sensor ADC reading\n"
      "  standby on|off           Toggle Soft Standby (LED/Wi-Fi OFF)\n"
      "  test pdr <N>             Send N sequential TEST packets for PDR check\n"
      "  test rtt <N>             Send N TEST packets and log RTT from server ack\n"
      "--------------------------------\n");
}

void printStatus(const PosSnapshot& p) {
  const NetSnapshot n = gApp.readNet();
  const AlertSnapshot a = gApp.readAlert();
  gApp.logPrintf("\n--- KELANA STATUS ---\n");
  gApp.logPrintf("  ID: %s | FW: %s | Standby: %s | Heap: %u B\n", n.deviceId, KELANA_FW_VERSION,
                 gApp.isStandby() ? "ON" : "OFF", ESP.getFreeHeap());
  gApp.logPrintf("  WiFi: %s (%s, RSSI=%ld dBm) | NTP: %s\n",
                 n.wifiConnected ? "OK" : "DOWN", n.ssid, static_cast<long>(n.rssi),
                 n.ntpSynced ? "SYNC" : "NO");
  gApp.logPrintf("  MQTT: %s (%s:%u) | Queue: %u | Dropped: %u\n",
                 n.mqttConnected ? "CONNECTED" : "DISCONNECTED", n.mqttHost, n.mqttPort,
                 n.queued, n.dropped);
  if (p.hasHdg) {
    gApp.logPrintf("  Pos: fix=%d sim=%d sat=%u lat=%.6f lon=%.6f spd=%.1f hdg=%.1f\n",
                   p.fix ? 1 : 0, p.sim ? 1 : 0, p.sat, p.lat, p.lon, p.spd, p.hdg);
  } else {
    gApp.logPrintf("  Pos: fix=%d sim=%d sat=%u lat=%.6f lon=%.6f spd=%.1f hdg=null\n",
                   p.fix ? 1 : 0, p.sim ? 1 : 0, p.sat, p.lat, p.lon, p.spd);
  }
  if (gSimEnabled) {
    gApp.logPrintf("  Sim: track=%s pts=%u dist=%.0fm spd=%.1f paused=%d\n",
                   gSim.name(), static_cast<unsigned>(gSim.pointCount()), gSim.distanceM(),
                   gSim.speedKmh(), gSim.isPaused() ? 1 : 0);
  }
  gApp.logPrintf("  Rain: %s (ADC=%d spread=%d thresh=%d)\n",
                 p.rain ? "WET" : "DRY", p.rainAdc, p.rainSpread, RAIN_ADC_THRESHOLD);
  gApp.logPrintf("  Alert: %s hid=%s type=%s dist=%dm n=%d\n",
                 kelana::alertStateStr(a.state), a.hid[0] ? a.hid : "-",
                 a.type[0] ? a.type : "-", a.distM, a.reporters);
  gApp.logPrintf("  Stack HWM (bytes free): Sensors=%u Net=%u UI=%u\n",
                 gApp.hSensors ? uxTaskGetStackHighWaterMark(gApp.hSensors) * sizeof(StackType_t) : 0,
                 gApp.hNet ? uxTaskGetStackHighWaterMark(gApp.hNet) * sizeof(StackType_t) : 0,
                 gApp.hUi ? uxTaskGetStackHighWaterMark(gApp.hUi) * sizeof(StackType_t) : 0);
  gApp.logPrintf("---------------------\n");
}

void handleCliLine(char* line, const PosSnapshot& pos, uint32_t nowMs) {
  // Trim trailing whitespace
  size_t len = strlen(line);
  while (len > 0 && (line[len - 1] == '\r' || line[len - 1] == '\n' || line[len - 1] == ' ')) {
    line[--len] = '\0';
  }
  if (len == 0) return;

  char* tok[4] = {nullptr, nullptr, nullptr, nullptr};
  int argc = 0;
  char* p = line;
  while (*p && argc < 4) {
    while (*p == ' ') ++p;
    if (!*p) break;
    tok[argc++] = p;
    while (*p && *p != ' ') ++p;
    if (*p) *p++ = '\0';
  }
  if (argc == 0) return;

  if (kelana::iequals(tok[0], "help")) {
    printHelp();
  } else if (kelana::iequals(tok[0], "status")) {
    printStatus(pos);
  } else if (kelana::iequals(tok[0], "rain")) {
    gApp.logPrintf("[RAIN] ADC=%d spread=%d confirmed=%s (thresh=%d)\n",
                   pos.rainAdc, pos.rainSpread, pos.rain ? "true" : "false", RAIN_ADC_THRESHOLD);
  } else if (kelana::iequals(tok[0], "standby") && argc >= 2) {
    const bool on = kelana::iequals(tok[1], "on");
    gApp.setStandby(on);
    if (on) gApp.writeAlert(AlertSnapshot{});
    gApp.emitUi(UiEventKind::STANDBY_TOGGLED, on ? 1 : 0);
    gApp.logPrintf("[PWR] Soft Standby %s\n", on ? "ON (OFF)" : "OFF (WAKE)");
  } else if (kelana::iequals(tok[0], "wifi") && argc >= 2) {
    NetCmd cmd{};
    cmd.kind = NetCmdKind::SET_WIFI;
    strncpy(cmd.a, tok[1], sizeof(cmd.a) - 1);
    if (argc >= 3) strncpy(cmd.b, tok[2], sizeof(cmd.b) - 1);
    xQueueSend(gApp.qNetCmd, &cmd, pdMS_TO_TICKS(50));
  } else if (kelana::iequals(tok[0], "mqtt") && argc >= 2) {
    NetCmd cmd{};
    cmd.kind = NetCmdKind::SET_MQTT;
    strncpy(cmd.a, tok[1], sizeof(cmd.a) - 1);
    cmd.num = (argc >= 3) ? static_cast<uint16_t>(atoi(tok[2])) : MQTT_PORT;
    if (cmd.num == 0) cmd.num = MQTT_PORT;
    xQueueSend(gApp.qNetCmd, &cmd, pdMS_TO_TICKS(50));
  } else if (kelana::iequals(tok[0], "mqttauth") && argc >= 3) {
    NetCmd cmd{};
    cmd.kind = NetCmdKind::SET_MQTT_AUTH;
    if (strcmp(tok[1], "-") != 0) strncpy(cmd.a, tok[1], sizeof(cmd.a) - 1);
    if (strcmp(tok[2], "-") != 0) strncpy(cmd.b, tok[2], sizeof(cmd.b) - 1);
    xQueueSend(gApp.qNetCmd, &cmd, pdMS_TO_TICKS(50));
  } else if (kelana::iequals(tok[0], "sim") && argc >= 2) {
    if (kelana::iequals(tok[1], "on")) {
      gSimEnabled = true;
      gSim.setPaused(false);
      gApp.emitUi(UiEventKind::SIM_TOGGLED, 1);
      gApp.logPrintf("[SIM] ON (track=%s, speed=%.1f km/h; use 'sim pause' to stop for buttons)\n",
                     gSim.name(), gSim.speedKmh());
    } else if (kelana::iequals(tok[1], "off")) {
      gSimEnabled = false;
      gApp.emitUi(UiEventKind::SIM_TOGGLED, 0);
      gApp.logPrintf("[SIM] OFF (using real GPS NEO-6M)\n");
    } else if (kelana::iequals(tok[1], "pause") || kelana::iequals(tok[1], "stop")) {
      gSim.setPaused(true);
      gApp.logPrintf("[SIM] PAUSED (0 km/h — physical buttons now accepted)\n");
    } else if (kelana::iequals(tok[1], "go") || kelana::iequals(tok[1], "resume")) {
      gSim.setPaused(false);
      gApp.logPrintf("[SIM] RESUMED (%.1f km/h)\n", gSim.speedKmh());
    } else if (kelana::iequals(tok[1], "speed") && argc >= 3) {
      gSim.setSpeed(static_cast<float>(atof(tok[2])));
      gApp.logPrintf("[SIM] Speed=%.1f km/h\n", gSim.speedKmh());
    } else if (kelana::iequals(tok[1], "autostop") && argc >= 3) {
      bool on = kelana::iequals(tok[2], "on");
      gSim.setAutoStop(on);
      gApp.logPrintf("[SIM] AutoStop=%s\n", on ? "ON" : "OFF");
    } else {
      gApp.logPrintf("[CLI] Usage: sim on|off|pause|go|speed <kmh>|autostop on|off\n");
    }
  } else if (kelana::iequals(tok[0], "track") && argc >= 2) {
    gSim.loadPreset(tok[1]);
    gApp.logPrintf("[SIM] Loaded track '%s' (%u pts)\n", gSim.name(), static_cast<unsigned>(gSim.pointCount()));
  } else if (kelana::iequals(tok[0], "report") && argc >= 2) {
    kelana::ReportType rtype;
    if (!kelana::parseReportType(tok[1], rtype)) {
      gApp.logPrintf("[CLI] Unknown type '%s'. Use HALANGAN|MACET|GENANGAN|HUJAN|CLEAR\n", tok[1]);
      return;
    }
    if (!pos.fix) {
      gApp.logPrintf("[CLI] No GPS fix yet. Run 'sim on' to send test reports indoors.\n");
      return;
    }
    kelana::ReportItem item{};
    item.type = rtype;
    item.lat = pos.lat;
    item.lon = pos.lon;
    item.hdg = pos.hdg;
    item.hasHdg = pos.hasHdg;
    item.spd = pos.spd;
    item.rain = pos.rain;
    item.sim = pos.sim;
    item.ts = currentEpochSec();
    item.upMs = nowMs;
    enqueueReport(item);
    gApp.emitUi(UiEventKind::REPORT_OK);
    gApp.logPrintf("[CLI] Queued %s at %.6f,%.6f (rain=%d sim=%d)\n",
                   kelana::reportTypeStr(rtype), item.lat, item.lon, item.rain ? 1 : 0, item.sim ? 1 : 0);
  } else if (kelana::iequals(tok[0], "test") && argc >= 3) {
    int n = atoi(tok[2]);
    if (n < 1) n = 1;
    if (n > 200) n = 200;
    NetCmd cmd{};
    cmd.num = static_cast<uint16_t>(n);
    if (kelana::iequals(tok[1], "pdr")) {
      cmd.kind = NetCmdKind::START_TEST_PDR;
      xQueueSend(gApp.qNetCmd, &cmd, pdMS_TO_TICKS(50));
    } else if (kelana::iequals(tok[1], "rtt")) {
      cmd.kind = NetCmdKind::START_TEST_RTT;
      xQueueSend(gApp.qNetCmd, &cmd, pdMS_TO_TICKS(50));
    } else {
      gApp.logPrintf("[CLI] Usage: test pdr <N> | test rtt <N>\n");
    }
  } else {
    gApp.logPrintf("[CLI] Unknown command '%s'. Type 'help'.\n", tok[0]);
  }
}

void applySimCmd(const SimCmd& sc) {
  switch (sc.kind) {
    case SimCmdKind::SET_SIM_ENABLED:
      gSimEnabled = sc.flag;
      gApp.emitUi(UiEventKind::SIM_TOGGLED, gSimEnabled ? 1 : 0);
      gApp.logPrintf("[SIM] Remote cmd: sim=%s\n", gSimEnabled ? "ON" : "OFF");
      break;
    case SimCmdKind::TOGGLE_SIM:
      gSimEnabled = !gSimEnabled;
      gApp.emitUi(UiEventKind::SIM_TOGGLED, gSimEnabled ? 1 : 0);
      gApp.logPrintf("[SIM] Toggled -> %s\n", gSimEnabled ? "ON" : "OFF");
      break;
    case SimCmdKind::LOAD_PRESET:
      gSim.loadPreset(sc.trackName);
      if (sc.speedKmh >= 0.0f) gSim.setSpeed(sc.speedKmh);
      gSim.setAutoStop(false);
      gSimEnabled = sc.flag;
      gApp.logPrintf("[SIM] Remote preset '%s' (sim=%d spd=%.1f)\n",
                     gSim.name(), gSimEnabled ? 1 : 0, gSim.speedKmh());
      break;
    case SimCmdKind::SET_TRACK_POINTS:
      gSim.setTrack(sc.trackName[0] ? sc.trackName : "server_cmd",
                    sc.pts, sc.numPts, sc.speedKmh, sc.startM, sc.loop);
      gSim.setAutoStop(false);
      gSimEnabled = sc.flag;
      gApp.logPrintf("[SIM] Remote polyline '%s' (%u pts, spd=%.1f, start=%.0fm, sim=%d)\n",
                     gSim.name(), sc.numPts, sc.speedKmh, sc.startM, gSimEnabled ? 1 : 0);
      break;
    case SimCmdKind::SET_SPEED:
      gSim.setSpeed(sc.speedKmh);
      break;
    case SimCmdKind::SET_PAUSED:
      gSim.setPaused(sc.flag);
      break;
    case SimCmdKind::SET_AUTOSTOP:
      gSim.setAutoStop(sc.flag);
      break;
  }
}

}  // namespace

void taskSensors(void* param) {
  (void)param;

  gGpsSerial.begin(GPS_BAUD, SERIAL_8N1, PIN_GPS_RX, PIN_GPS_TX);
  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);

  for (int i = 0; i < 6; ++i) {
    pinMode(gButtons[i].pin, INPUT_PULLUP);
    gButtons[i].deb.init(digitalRead(gButtons[i].pin) == HIGH);
  }

  PosSnapshot snap{};
  uint32_t lastStepMs = millis();
  uint32_t lastRainMs = 0;

  for (;;) {
    const uint32_t nowMs = millis();

    // 1. Drain GPS UART without blocking
    while (gGpsSerial.available() > 0) {
      gGps.encode(gGpsSerial.read());
    }

    // 2. Apply any server-pushed SIM_MODE / polyline commands
    SimCmd sc{};
    while (xQueueReceive(gApp.qSimCmd, &sc, 0) == pdTRUE) {
      applySimCmd(sc);
    }

    // 3. Update position snapshot (SIM_MODE vs live GPS)
    const uint32_t dtMs = nowMs - lastStepMs;
    lastStepMs = nowMs;

    if (gSimEnabled) {
      double slat = 0.0, slon = 0.0;
      float shdg = 0.0f, sspd = 0.0f;
      gSim.step(dtMs, slat, slon, shdg, sspd);
      gHeading.update(true, sspd, shdg, nowMs);

      snap.fix = true;
      snap.sim = true;
      snap.lat = slat;
      snap.lon = slon;
      snap.spd = sspd;
      snap.sat = 0;
      snap.hasHdg = gHeading.get(nowMs, snap.hdg);
    } else {
      const bool validLoc = gGps.location.isValid() && gGps.location.age() < 5000;
      snap.fix = validLoc;
      snap.sim = false;
      snap.sat = gGps.satellites.isValid() ? static_cast<uint8_t>(gGps.satellites.value()) : 0;
      if (validLoc) {
        snap.lat = gGps.location.lat();
        snap.lon = gGps.location.lng();
        snap.spd = gGps.speed.isValid() ? static_cast<float>(gGps.speed.kmph()) : 0.0f;
        if (gGps.course.isValid()) {
          gHeading.update(true, snap.spd, static_cast<float>(gGps.course.deg()), nowMs);
        }
        snap.hasHdg = gHeading.get(nowMs, snap.hdg);
      } else {
        snap.lat = 0.0;
        snap.lon = 0.0;
        snap.spd = 0.0f;
        snap.hasHdg = false;
      }
    }

    // 4. Sample LM393 rain sensor every 250ms
    if ((nowMs - lastRainMs) >= 250) {
      lastRainMs = nowMs;
      readRainAdc(snap.rainAdc, snap.rainSpread);
      snap.rain = gRain.update(snap.rainAdc, snap.rainSpread, nowMs);
    }

    snap.updatedMs = nowMs;
    gApp.writePos(snap);

    // 5. Flush tagged report if TAG_WHILE_MOVING was enabled and rider has stopped
    kelana::ReportItem tagged{};
    if (gGate.flushTagIfStopped(snap.fix, snap.spd, tagged)) {
      tagged.upMs = nowMs;
      enqueueReport(tagged);
      gApp.emitUi(UiEventKind::REPORT_OK);
      gApp.logPrintf("[BTN] Flushed tagged %s on stop\n", kelana::reportTypeStr(tagged.type));
    }

    // 6. Poll 6 physical buttons
    const bool inStandby = gApp.isStandby();
    for (int i = 0; i < 6; ++i) {
      const bool rawHigh = (digitalRead(gButtons[i].pin) == HIGH);
      const auto ev = gButtons[i].deb.update(
          rawHigh, nowMs, gButtons[i].isModeBtn, BUTTON_DEBOUNCE_MS, BUTTON_LONG_PRESS_MS,
          gButtons[i].isModeBtn ? BUTTON_DOUBLE_CLICK_MS : 0);

      if (gButtons[i].isModeBtn) {
        if (ev == kelana::ButtonDebouncer::Event::DOUBLE_CLICK) {
          const bool nextStandby = !gApp.isStandby();
          gApp.setStandby(nextStandby);
          if (nextStandby) {
            gApp.writeAlert(AlertSnapshot{});
          }
          gApp.emitUi(UiEventKind::STANDBY_TOGGLED, nextStandby ? 1 : 0);
          gApp.logPrintf("[BTN] SW6 2x -> Soft Standby %s\n",
                         nextStandby ? "ON (LED & Wi-Fi OFF)" : "OFF (WAKE)");
        } else if (!inStandby && ev == kelana::ButtonDebouncer::Event::SHORT_RELEASE) {
          gApp.emitUi(UiEventKind::MUTE_CURRENT);
        } else if (!inStandby && ev == kelana::ButtonDebouncer::Event::LONG_HOLD) {
          gSimEnabled = !gSimEnabled;
          gSim.setPaused(false);
          gSim.setAutoStop(true);  // built-in track pauses briefly every 350m for button tests
          gApp.emitUi(UiEventKind::SIM_TOGGLED, gSimEnabled ? 1 : 0);
          gApp.logPrintf("[BTN] SW6 hold -> SIM_MODE %s (track=%s)\n",
                         gSimEnabled ? "ON" : "OFF", gSim.name());
        }
      } else if (!inStandby && ev == kelana::ButtonDebouncer::Event::PRESSED) {
        kelana::ReportItem item{};
        item.type = gButtons[i].type;
        item.lat = snap.lat;
        item.lon = snap.lon;
        item.hdg = snap.hdg;
        item.hasHdg = snap.hasHdg;
        item.spd = snap.spd;
        item.rain = snap.rain;
        item.sim = snap.sim;
        item.ts = currentEpochSec();
        item.upMs = nowMs;

        const auto dec = gGate.onPress(item, snap.fix);
        if (dec == kelana::ButtonGate::Decision::SEND_NOW) {
          enqueueReport(item);
          gApp.emitUi(UiEventKind::REPORT_OK);
          gApp.logPrintf("[BTN] SW%d %s -> queued (%.6f,%.6f rain=%d)\n",
                         i + 1, gButtons[i].label, item.lat, item.lon, item.rain ? 1 : 0);
        } else if (dec == kelana::ButtonGate::Decision::TAGGED) {
          gApp.emitUi(UiEventKind::REPORT_TAGGED);
          gApp.logPrintf("[BTN] SW%d %s -> tagged while moving (%.1f km/h)\n",
                         i + 1, gButtons[i].label, snap.spd);
        } else {
          gApp.emitUi(UiEventKind::REPORT_REJECT);
          if (!snap.fix) {
            gApp.logPrintf("[BTN] SW%d %s REJECTED: no GPS fix (hold SW6 3s or 'sim on')\n",
                           i + 1, gButtons[i].label);
          } else {
            gApp.logPrintf("[BTN] SW%d %s REJECTED: moving %.1f > %.1f km/h (stop or 'sim pause')\n",
                           i + 1, gButtons[i].label, snap.spd, BUTTON_MAX_SPEED_KMH);
          }
        }
      }
    }

    // 7. Non-blocking Serial CLI parser
    while (Serial.available() > 0) {
      char c = static_cast<char>(Serial.read());
      if (c == '\n' || c == '\r') {
        if (gCliLen > 0) {
          gCliBuf[gCliLen] = '\0';
          handleCliLine(gCliBuf, snap, nowMs);
          gCliLen = 0;
        }
      } else if (gCliLen + 1 < sizeof(gCliBuf)) {
        gCliBuf[gCliLen++] = c;
      }
    }

    vTaskDelay(pdMS_TO_TICKS(15));
  }
}
