#pragma once
// Copy this file to secrets.h (git-ignored) and fill in real values.
//   cp include/secrets.example.h include/secrets.h

#define WIFI_SSID "your-hotspot-2.4GHz"
#define WIFI_PASS "your-password"

// Laptop IP on the hotspot network (check with `ipconfig`).
#define MQTT_HOST "192.168.43.100"
// Leave empty if Mosquitto allows anonymous access.
#define MQTT_USER ""
#define MQTT_PASS ""
