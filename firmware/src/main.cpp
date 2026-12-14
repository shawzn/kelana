// KELANA edge client entry point (Phase 2: 3-task FreeRTOS architecture, brief 7.1).

#include <Arduino.h>

#include "app_state.h"

AppContext gApp;

void setup() {
  Serial.begin(115200);
  delay(200);

  gApp.init();
  gApp.logPrintf("\n============================================\n");
  gApp.logPrintf("KELANA Edge Firmware v%s (FreeRTOS 3-Task)\n", KELANA_FW_VERSION);
  gApp.logPrintf("Type 'help' for Serial CLI commands.\n");
  gApp.logPrintf("============================================\n");

  // Brief 7.1: max 3 custom tasks, no manual core pinning.
  xTaskCreate(taskSensors, "Task_Sensors", 4096, nullptr, 2, &gApp.hSensors);
  xTaskCreate(taskNet,     "Task_Net",     6144, nullptr, 2, &gApp.hNet);
  xTaskCreate(taskUi,      "Task_UI",      3072, nullptr, 1, &gApp.hUi);
}

void loop() {
  // Arduino loop task is unused once the 3 FreeRTOS tasks are running.
  vTaskDelete(nullptr);
}
