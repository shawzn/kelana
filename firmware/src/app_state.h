#pragma once
// Shared FreeRTOS synchronization primitives and POD snapshots between the 3 KELANA tasks.

#include <Arduino.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/semphr.h>
#include <freertos/task.h>
#include <stdarg.h>

#include "config.h"
#include "kelana_core.h"

struct PosSnapshot {
  bool fix = false;
  bool sim = false;
  double lat = 0.0;
  double lon = 0.0;
  float hdg = 0.0f;
  bool hasHdg = false;
  float spd = 0.0f;
  uint8_t sat = 0;
  bool rain = false;
  int rainAdc = 4095;
  int rainSpread = 0;
  uint32_t updatedMs = 0;
};

struct AlertSnapshot {
  kelana::AlertState state = kelana::AlertState::NONE;
  char hid[20] = "";
  char type[16] = "";
  char turn[8] = "LURUS";
  char rleds[9] = "";
  uint8_t devSeg = 0;
  int distM = 0;
  int ageS = 0;
  int reporters = 0;
  uint32_t receivedMs = 0;
};

struct NetSnapshot {
  bool wifiConnected = false;
  bool mqttConnected = false;
  bool ntpSynced = false;
  int32_t rssi = 0;
  uint32_t queued = 0;
  uint32_t dropped = 0;
  char deviceId[16] = "kl-000000";
  char ssid[40] = "";
  char mqttHost[64] = "";
  uint16_t mqttPort = MQTT_PORT;
};

enum class UiEventKind : uint8_t {
  REPORT_OK = 0,
  REPORT_REJECT = 1,
  REPORT_TAGGED = 2,
  MUTE_CURRENT = 3,
  SIM_TOGGLED = 4,
  QUEUE_DROPPED = 5,
  STANDBY_TOGGLED = 6,
};

struct UiEvent {
  UiEventKind kind;
  uint8_t arg;  // optional (e.g. 1=on, 0=off)
};

enum class SimCmdKind : uint8_t {
  SET_SIM_ENABLED = 0,
  TOGGLE_SIM = 1,
  LOAD_PRESET = 2,
  SET_TRACK_POINTS = 3,
  SET_SPEED = 4,
  SET_PAUSED = 5,
  SET_AUTOSTOP = 6,
};

struct SimCmd {
  SimCmdKind kind = SimCmdKind::SET_SIM_ENABLED;
  bool flag = false;
  bool loop = true;
  float speedKmh = SIM_DEFAULT_SPEED_KMH;
  float startM = 0.0f;
  char trackName[32] = "";
  uint8_t numPts = 0;
  kelana::LatLon pts[SIM_MAX_POINTS]{};
};

enum class NetCmdKind : uint8_t {
  SET_WIFI = 0,
  SET_MQTT = 1,
  SET_MQTT_AUTH = 2,
  START_TEST_PDR = 3,
  START_TEST_RTT = 4,
};

struct NetCmd {
  NetCmdKind kind = NetCmdKind::SET_WIFI;
  char a[64] = "";
  char b[64] = "";
  uint16_t num = 0;
};

struct AppContext {
  SemaphoreHandle_t stateMutex = nullptr;
  SemaphoreHandle_t logMutex = nullptr;

  QueueHandle_t qReport = nullptr;  // Task_Sensors -> Task_Net
  QueueHandle_t qSimCmd = nullptr;  // Task_Net / CLI -> Task_Sensors
  QueueHandle_t qNetCmd = nullptr;  // CLI -> Task_Net
  QueueHandle_t qUiEvent = nullptr; // Task_Sensors / Task_Net -> Task_UI

  TaskHandle_t hSensors = nullptr;
  TaskHandle_t hNet = nullptr;
  TaskHandle_t hUi = nullptr;

  PosSnapshot pos{};
  AlertSnapshot alert{};
  NetSnapshot net{};
  volatile bool standby = false;

  void init() {
    stateMutex = xSemaphoreCreateMutex();
    logMutex = xSemaphoreCreateMutex();
    qReport = xQueueCreate(16, sizeof(kelana::ReportItem));
    qSimCmd = xQueueCreate(4, sizeof(SimCmd));
    qNetCmd = xQueueCreate(4, sizeof(NetCmd));
    qUiEvent = xQueueCreate(8, sizeof(UiEvent));
  }

  void logPrintf(const char* fmt, ...) {
    char buf[256];
    va_list args;
    va_start(args, fmt);
    vsnprintf(buf, sizeof(buf), fmt, args);
    va_end(args);
    if (logMutex && xSemaphoreTake(logMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
      Serial.print(buf);
      xSemaphoreGive(logMutex);
    } else {
      Serial.print(buf);
    }
  }

  PosSnapshot readPos() {
    PosSnapshot out{};
    if (xSemaphoreTake(stateMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
      out = pos;
      xSemaphoreGive(stateMutex);
    }
    return out;
  }

  void writePos(const PosSnapshot& p) {
    if (xSemaphoreTake(stateMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
      pos = p;
      xSemaphoreGive(stateMutex);
    }
  }

  AlertSnapshot readAlert() {
    AlertSnapshot out{};
    if (xSemaphoreTake(stateMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
      out = alert;
      xSemaphoreGive(stateMutex);
    }
    return out;
  }

  void writeAlert(const AlertSnapshot& a) {
    if (xSemaphoreTake(stateMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
      alert = a;
      xSemaphoreGive(stateMutex);
    }
  }

  NetSnapshot readNet() {
    NetSnapshot out{};
    if (xSemaphoreTake(stateMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
      out = net;
      xSemaphoreGive(stateMutex);
    }
    return out;
  }

  void writeNet(const NetSnapshot& n) {
    if (xSemaphoreTake(stateMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
      net = n;
      xSemaphoreGive(stateMutex);
    }
  }

  bool isStandby() const { return standby; }
  void setStandby(bool on) { standby = on; }

  void emitUi(UiEventKind kind, uint8_t arg = 0) {
    UiEvent ev{kind, arg};
    xQueueSend(qUiEvent, &ev, 0);
  }
};

extern AppContext gApp;

void taskSensors(void* param);
void taskNet(void* param);
void taskUi(void* param);
