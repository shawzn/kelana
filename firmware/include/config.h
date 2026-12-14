#pragma once
// KELANA firmware configuration. All thresholds live here (brief section 7).
// Initial values; tune after testing and record changes in DECISIONS.md.

#define KELANA_FW_VERSION "0.2.0"

// ---------- Timing ----------
#define POS_INTERVAL_MOVING_MS 5000
#define POS_INTERVAL_IDLE_MS 10000
#define STATUS_INTERVAL_MS 10000

// ---------- Motion / safety ----------
#define SPEED_MOVING_KMH 5.0f
#define BUTTON_MAX_SPEED_KMH 120.0f  // allow tactile handlebar reporting & CLEAR while riding
// false: reject button above max speed. true: tag while moving, send on stop.
#define TAG_WHILE_MOVING false
#define HEADING_VALID_MIN_SPEED_KMH 7.0f
#define HEADING_MAX_AGE_S 120

// ---------- Buttons ----------
#define BUTTON_DEBOUNCE_MS 30
#define BUTTON_DOUBLE_CLICK_MS 380  // 2x quick click on SW6 Black toggles Soft Standby (OFF/ON)
#define BUTTON_LONG_PRESS_MS 3000   // 3s hold on SW6 Black (MODE) toggles SIM_MODE

// ---------- Offline queue ----------
#define QUEUE_MAX 50

// ---------- Rain sensor ----------
#define RAIN_HOLD_MS 3000
#define RAIN_SAMPLES 8
// Calibrated on 9x15 PCB (3.3V): Dry=4095 (spread 0), Wet=1835..2022 -> threshold 2800.
#define RAIN_ADC_THRESHOLD 2800
#define RAIN_ADC_MAX_SPREAD 400
#define RAIN_WET_IS_LOW true

// ---------- Alerts / UI ----------
// Server message older than this => stale (blue). 3x moving position interval.
#define ALERT_STALE_MS (3 * POS_INTERVAL_MOVING_MS)
#define ALERT_NEAR_RADIUS_M 400
#define ALERT_HID_MEMORY 8
#define WS2812_NUM_LEDS 8        // Number of pixels on WS2812 stick
#define WS2812_BRIGHTNESS 40     // Software brightness cap (0-255, ~16% nyaman di mata & hemat daya)

// ---------- Network ----------
#define WIFI_SLEEP_DISABLED true   // keep Wi-Fi awake for instant button & alert latency
#define MQTT_PORT 1883
#define MQTT_KEEPALIVE_S 15
#define RECONNECT_BACKOFF_MIN_MS 1000
#define RECONNECT_BACKOFF_MAX_MS 30000
#define NTP_SERVER "pool.ntp.org"

// ---------- SIM_MODE ----------
#define SIM_DEFAULT_SPEED_KMH 25.0f
#define SIM_MAX_POINTS 25
#define SIM_STOP_INTERVAL_M 350.0f  // brief stop point along built-in route for safety-gate demo
#define SIM_STOP_HOLD_MS 8000       // stay at 0 km/h for 8s at stop point so rider can press report

// ---------- Pins (ESP32 DevKit V1, brief section 6) ----------
#define PIN_GPS_RX 16  // ESP32 RX2 <- GPS TX
#define PIN_GPS_TX 17  // ESP32 TX2 -> GPS RX
#define GPS_BAUD 9600
#define PIN_BTN_HALANGAN 32  // SW1 (Red) — UX label: INSIDEN (accident/fallen tree/obstacle)
#define PIN_BTN_INSIDEN PIN_BTN_HALANGAN
#define PIN_BTN_MACET 33     // SW2 (Yellow)
#define PIN_BTN_GENANGAN 25  // SW3 (Blue)
#define PIN_BTN_HUJAN 26     // SW4 (White)
#define PIN_BTN_CLEAR 27     // SW5 (Green) — UX label: AMAN (CLEAR)
#define PIN_BTN_MODE 14      // SW6 (Black: 1x = mute, 2x = Soft Standby OFF/ON, 3s hold = SIM_MODE)
#define PIN_RAIN_AO 34  // ADC1 only (ADC2 conflicts with Wi-Fi)
#define PIN_WS2812_DATA 18  // Data IN LED stick WS2812
#define PIN_BUZZER 13
