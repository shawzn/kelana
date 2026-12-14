// Task_UI: owns WS2812 8-LED stick and 5V buzzer (non-blocking 20ms state machine).

#include <Adafruit_NeoPixel.h>

#include "app_state.h"

namespace {

Adafruit_NeoPixel gStrip(WS2812_NUM_LEDS, PIN_WS2812_DATA, NEO_GRB + NEO_KHZ800);

struct BeepPattern {
  uint8_t remaining = 0;
  uint16_t onMs = 0;
  uint16_t offMs = 0;
  bool active = false;
  uint32_t nextEdgeMs = 0;

  void start(uint8_t count, uint16_t onDuration, uint16_t offDuration, uint32_t nowMs) {
    remaining = count;
    onMs = onDuration;
    offMs = offDuration;
    active = true;
    nextEdgeMs = nowMs + onMs;
    digitalWrite(PIN_BUZZER, HIGH);
  }

  void stop() {
    remaining = 0;
    active = false;
    digitalWrite(PIN_BUZZER, LOW);
  }

  bool isIdle() const {
    return remaining == 0 && !active;
  }

  void update(uint32_t nowMs) {
    if (remaining == 0 && !active) return;
    if (static_cast<int32_t>(nowMs - nextEdgeMs) < 0) return;

    if (active) {
      digitalWrite(PIN_BUZZER, LOW);
      active = false;
      if (remaining > 0) --remaining;
      if (remaining > 0) {
        nextEdgeMs = nowMs + offMs;
      }
    } else if (remaining > 0) {
      digitalWrite(PIN_BUZZER, HIGH);
      active = true;
      nextEdgeMs = nowMs + onMs;
    }
  }
};

void fillStrip(uint8_t r, uint8_t g, uint8_t b) {
  const uint32_t c = gStrip.Color(r, g, b);
  for (int i = 0; i < WS2812_NUM_LEDS; ++i) {
    gStrip.setPixelColor(i, c);
  }
  gStrip.show();
}

void fillAlternating(uint8_t r1, uint8_t g1, uint8_t b1, uint8_t r2, uint8_t g2, uint8_t b2, bool swap) {
  const uint32_t c1 = gStrip.Color(r1, g1, b1);
  const uint32_t c2 = gStrip.Color(r2, g2, b2);
  for (int i = 0; i < WS2812_NUM_LEDS; ++i) {
    bool first = ((i % 2) == 0) ^ swap;
    gStrip.setPixelColor(i, first ? c1 : c2);
  }
  gStrip.show();
}

void fillRange(int startIdx, int endIdx, uint8_t r, uint8_t g, uint8_t b, uint8_t bgR = 0, uint8_t bgG = 0, uint8_t bgB = 0) {
  const uint32_t fg = gStrip.Color(r, g, b);
  const uint32_t bg = gStrip.Color(bgR, bgG, bgB);
  for (int i = 0; i < WS2812_NUM_LEDS; ++i) {
    gStrip.setPixelColor(i, (i >= startIdx && i <= endIdx) ? fg : bg);
  }
  gStrip.show();
}

void renderRouteSegments(const char* rleds, uint8_t devSeg, uint32_t nowMs) {
  const bool pulse = ((nowMs / 450) % 2) == 0;
  for (int i = 0; i < WS2812_NUM_LEDS; ++i) {
    const char ch = rleds[i];
    uint8_t r = 0, g = 45, b = 0;  // CLEAR: dim green
    if (ch == 'H') { r = 255; g = 0; b = 0; }          // Insiden: Red
    else if (ch == 'M') { r = 255; g = 140; b = 0; }   // Macet: Amber/Yellow
    else if (ch == 'G') { r = 0; g = 90; b = 255; }    // Genangan: Blue
    else if (ch == 'R') { r = 200; g = 235; b = 255; } // Hujan: White-Cyan
    else if (devSeg == static_cast<uint8_t>(i + 1)) {
      r = 0; g = pulse ? 255 : 90; b = 0;  // Rider current segment: pure bright green (no blue tint)
    }
    gStrip.setPixelColor(i, gStrip.Color(r, g, b));
  }
  gStrip.show();
}

void categoryColor(const char* type, uint8_t& r, uint8_t& g, uint8_t& b) {
  if (!type || type[0] == '\0') { r = 255; g = 0; b = 0; return; }
  if (strcmp(type, "MACET") == 0) {
    r = 255; g = 140; b = 0;   // Yellow/Amber (Tombol Kuning)
  } else if (strcmp(type, "GENANGAN") == 0) {
    r = 0; g = 90; b = 255;    // Blue (Tombol Biru)
  } else if (strcmp(type, "HUJAN") == 0) {
    r = 200; g = 235; b = 255; // White-Cyan (Tombol Putih)
  } else {
    r = 255; g = 0; b = 0;     // Red (HALANGAN/Insiden — Tombol Merah)
  }
}

void fillTurnAlert(const char* turn, uint8_t r, uint8_t g, uint8_t b, bool on) {
  const uint8_t dimR = r / 12, dimG = g / 12, dimB = b / 12;
  if (strcmp(turn, "KIRI") == 0) {
    fillRange(0, 3, on ? r : dimR, on ? g : dimG, on ? b : dimB, 0, 20, 0);
  } else if (strcmp(turn, "KANAN") == 0) {
    fillRange(4, 7, on ? r : dimR, on ? g : dimG, on ? b : dimB, 0, 20, 0);
  } else {
    fillStrip(on ? r : dimR, on ? g : dimG, on ? b : dimB);
  }
}

}  // namespace

void taskUi(void* param) {
  (void)param;
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);

  gStrip.begin();
  gStrip.setBrightness(WS2812_BRIGHTNESS);
  fillStrip(0, 80, 220);

  BeepPattern buzzer;
  uint32_t overrideUntilMs = 0;
  uint8_t ovR = 0, ovG = 0, ovB = 0;
  bool buzzerMuted = false;
  bool wasAlertMode = false;
  bool standbyLedOff = false;
  uint32_t nextAlertBeepMs = 0;

  for (;;) {
    const uint32_t nowMs = millis();
    const PosSnapshot pos = gApp.readPos();
    const AlertSnapshot al = gApp.readAlert();
    const NetSnapshot net = gApp.readNet();

    // Handle one-shot UI events from Task_Sensors / Task_Net
    UiEvent ev{};
    while (xQueueReceive(gApp.qUiEvent, &ev, 0) == pdTRUE) {
      switch (ev.kind) {
        case UiEventKind::REPORT_OK:
          ovR = 0; ovG = 255; ovB = 0;
          overrideUntilMs = nowMs + 350;
          buzzer.start(1, 70, 60, nowMs);
          break;
        case UiEventKind::REPORT_TAGGED:
          ovR = 0; ovG = 220; ovB = 180;
          overrideUntilMs = nowMs + 350;
          buzzer.start(1, 50, 50, nowMs);
          break;
        case UiEventKind::REPORT_REJECT:
        case UiEventKind::QUEUE_DROPPED:
          ovR = 255; ovG = 0; ovB = 40;
          overrideUntilMs = nowMs + 450;
          buzzer.start(2, 140, 80, nowMs);
          break;
        case UiEventKind::MUTE_CURRENT:
          buzzerMuted = !buzzerMuted;
          if (buzzerMuted) {
            buzzer.stop();
            ovR = 160; ovG = 0; ovB = 255;  // Violet flash = muted
            overrideUntilMs = nowMs + 280;
            gApp.logPrintf("[UI] Buzzer MUTED (press SW6 Black again to unmute)\n");
          } else {
            ovR = 0; ovG = 220; ovB = 255;  // Cyan flash = unmuted
            overrideUntilMs = nowMs + 280;
            buzzer.start(1, 55, 45, nowMs);
            nextAlertBeepMs = nowMs + 260;
            gApp.logPrintf("[UI] Buzzer UNMUTED (active)\n");
          }
          break;
        case UiEventKind::SIM_TOGGLED:
          ovR = 0; ovG = 190; ovB = 255;
          overrideUntilMs = nowMs + 450;
          buzzer.start(ev.arg ? 2 : 1, 55, 60, nowMs);
          break;
        case UiEventKind::STANDBY_TOGGLED:
          buzzer.stop();
          standbyLedOff = false;
          if (ev.arg) {
            ovR = 180; ovG = 40; ovB = 0;   // Warm amber-red flash = going OFF
            overrideUntilMs = nowMs + 220;
            buzzer.start(1, 90, 40, nowMs);
          } else {
            ovR = 0; ovG = 220; ovB = 120;  // Green-cyan flash = waking ON
            overrideUntilMs = nowMs + 300;
            buzzer.start(2, 45, 45, nowMs);
          }
          break;
      }
    }

    // Soft Standby: finish brief shutdown beep/flash, then keep LEDs & buzzer 100% OFF
    if (gApp.isStandby()) {
      wasAlertMode = false;
      buzzer.update(nowMs);
      if (static_cast<int32_t>(nowMs - overrideUntilMs) < 0) {
        fillStrip(ovR, ovG, ovB);
        vTaskDelay(pdMS_TO_TICKS(20));
      } else {
        if (!buzzer.isIdle()) buzzer.stop();
        if (!standbyLedOff) {
          fillStrip(0, 0, 0);
          standbyLedOff = true;
        }
        vTaskDelay(pdMS_TO_TICKS(50));
      }
      continue;
    }
    standbyLedOff = false;

    const bool alertFresh = (al.receivedMs != 0) && ((nowMs - al.receivedMs) <= ALERT_STALE_MS);
    const kelana::LedMode mode =
        kelana::resolveLedMode(net.mqttConnected, pos.fix, al.state, alertFresh, al.distM);

    const bool isAlertMode = (mode == kelana::LedMode::CONFIRMED_RED_NEAR ||
                              mode == kelana::LedMode::CONFIRMED_RED_EARLY ||
                              mode == kelana::LedMode::PENDING_YELLOW);

    // Continuous rhythmic alert buzzer while inside hazard zone; SW6 toggles mute on/off
    if (isAlertMode) {
      if (!wasAlertMode) {
        nextAlertBeepMs = nowMs;  // Sound immediately upon entering alert
      }
      if (!buzzerMuted && buzzer.isIdle() && static_cast<int32_t>(nowMs - nextAlertBeepMs) >= 0) {
        if (mode == kelana::LedMode::CONFIRMED_RED_NEAR) {
          buzzer.start(2, 65, 50, nowMs);
          nextAlertBeepMs = nowMs + 340;
        } else if (mode == kelana::LedMode::CONFIRMED_RED_EARLY) {
          buzzer.start(1, 75, 55, nowMs);
          nextAlertBeepMs = nowMs + 500;
        } else {
          buzzer.start(1, 60, 55, nowMs);
          nextAlertBeepMs = nowMs + 750;
        }
      }
    } else if (wasAlertMode && !buzzer.isIdle() && static_cast<int32_t>(nowMs - overrideUntilMs) >= 0) {
      buzzer.stop();
    }
    wasAlertMode = isAlertMode;

    buzzer.update(nowMs);

    // Render LED strip
    if (static_cast<int32_t>(nowMs - overrideUntilMs) < 0) {
      fillStrip(ovR, ovG, ovB);
    } else {
      uint8_t cr = 255, cg = 0, cb = 0;
      categoryColor(al.type, cr, cg, cb);
      switch (mode) {
        case kelana::LedMode::NO_MQTT_VIOLET: {
          // Slow violet blink (1 Hz, silent — Wi-Fi or MQTT disconnected)
          bool on = ((nowMs / 500) % 2) == 0;
          fillStrip(on ? 150 : 10, 0, on ? 220 : 15);
          break;
        }
        case kelana::LedMode::NO_GPS_SCAN: {
          // Blue scanning chase across LED 1..8 (MQTT OK, searching for GPS fix)
          const int head = static_cast<int>((nowMs / 160) % WS2812_NUM_LEDS);
          for (int i = 0; i < WS2812_NUM_LEDS; ++i) {
            if (i == head) {
              gStrip.setPixelColor(i, gStrip.Color(0, 110, 255));
            } else if (((i + 1) % WS2812_NUM_LEDS) == head) {
              gStrip.setPixelColor(i, gStrip.Color(0, 30, 90));
            } else {
              gStrip.setPixelColor(i, gStrip.Color(0, 0, 12));
            }
          }
          gStrip.show();
          break;
        }
        case kelana::LedMode::STALE_BLUE: {
          // Steady dim cyan-blue (MQTT + GPS OK, waiting for server alert/heartbeat)
          fillStrip(0, 45, 110);
          break;
        }
        case kelana::LedMode::CLEAR_GREEN: {
          if (strlen(al.rleds) == WS2812_NUM_LEDS) {
            renderRouteSegments(al.rleds, al.devSeg, nowMs);
          } else {
            fillStrip(0, 120, 0);
          }
          break;
        }
        case kelana::LedMode::PENDING_YELLOW: {
          // Pending (50%): slow 1 Hz blink in hazard category color
          bool on = ((nowMs / 500) % 2) == 0;
          fillTurnAlert(al.turn, cr, cg, cb, on);
          break;
        }
        case kelana::LedMode::CONFIRMED_RED_NEAR: {
          // Confirmed near (<=400m): fast 5 Hz blink in hazard category color
          bool on = ((nowMs / 100) % 2) == 0;
          fillTurnAlert(al.turn, cr, cg, cb, on);
          break;
        }
        case kelana::LedMode::CONFIRMED_RED_EARLY: {
          // Early warning (>400m): alternating 2 Hz in hazard category color
          bool swap = ((nowMs / 250) % 2) == 0;
          const uint8_t dR = cr / 4, dG = cg / 4, dB = cb / 4;
          if (strcmp(al.turn, "KIRI") == 0) {
            fillRange(0, 3, swap ? cr : dR, swap ? cg : dG, swap ? cb : dB, 0, 20, 0);
          } else if (strcmp(al.turn, "KANAN") == 0) {
            fillRange(4, 7, swap ? cr : dR, swap ? cg : dG, swap ? cb : dB, 0, 20, 0);
          } else {
            fillAlternating(cr, cg, cb, dR, dG, dB, swap);
          }
          break;
        }
      }
    }

    vTaskDelay(pdMS_TO_TICKS(20));
  }
}
