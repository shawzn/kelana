#include <unity.h>
#include "kelana_core.h"

using namespace kelana;

void test_heading_validity_and_expiry() {
  HeadingTracker ht;
  float out = -1.0f;
  TEST_ASSERT_FALSE(ht.get(1000, out));
  // Below min speed -> ignored
  ht.update(true, 4.0f, 90.0f, 1000);
  TEST_ASSERT_FALSE(ht.get(1000, out));
  // Valid moving heading
  ht.update(true, 15.0f, 365.0f, 2000);
  TEST_ASSERT_TRUE(ht.get(2000 + 60000, out));
  TEST_ASSERT_FLOAT_WITHIN(0.1f, 5.0f, out);
  // Expired after HEADING_MAX_AGE_S
  TEST_ASSERT_FALSE(ht.get(2000 + (HEADING_MAX_AGE_S + 1) * 1000UL, out));
}

void test_button_safety_gate_default_and_tag() {
  ButtonGate gate;
  ReportItem r{};
  r.type = ReportType::GENANGAN;
  r.spd = 20.0f;
  TEST_ASSERT_EQUAL(ButtonGate::Decision::REJECT, gate.onPress(r, true, false));
  TEST_ASSERT_EQUAL(ButtonGate::Decision::REJECT, gate.onPress(r, false, false));

  r.spd = 0.0f;
  TEST_ASSERT_EQUAL(ButtonGate::Decision::SEND_NOW, gate.onPress(r, true, false));

  // Optional TAG_WHILE_MOVING
  r.spd = 25.0f;
  TEST_ASSERT_EQUAL(ButtonGate::Decision::TAGGED, gate.onPress(r, true, true));
  ReportItem flushed{};
  TEST_ASSERT_FALSE(gate.flushTagIfStopped(true, 12.0f, flushed));
  TEST_ASSERT_TRUE(gate.flushTagIfStopped(true, 2.0f, flushed));
  TEST_ASSERT_EQUAL(ReportType::GENANGAN, flushed.type);
}

void test_offline_queue_fifo_and_drop_oldest() {
  OfflineReportQueue q;
  for (uint32_t i = 1; i <= QUEUE_MAX; ++i) {
    ReportItem it{};
    it.seq = i;
    TEST_ASSERT_TRUE(q.push(it));
  }
  TEST_ASSERT_EQUAL_UINT32(0, q.dropped());
  ReportItem extra{};
  extra.seq = QUEUE_MAX + 1;
  TEST_ASSERT_FALSE(q.push(extra));
  TEST_ASSERT_EQUAL_UINT32(1, q.dropped());
  TEST_ASSERT_EQUAL_UINT32(2, q.peek()->seq);

  q.markAllQueued();
  TEST_ASSERT_TRUE(q.peek()->queued);
  q.pop();
  TEST_ASSERT_EQUAL_UINT32(3, q.peek()->seq);
}

void test_hid_memory_once_and_mute() {
  HidMemory mem;
  TEST_ASSERT_TRUE(mem.shouldBuzz("h_00001"));
  TEST_ASSERT_FALSE(mem.shouldBuzz("h_00001"));
  mem.mute("h_00002");
  TEST_ASSERT_FALSE(mem.shouldBuzz("h_00002"));
  mem.clearMute();
  TEST_ASSERT_TRUE(mem.shouldBuzz("h_00002"));
}

void test_rain_hold_and_led_modes() {
  RainTracker rt;
  TEST_ASSERT_FALSE(rt.update(1900, 30, 1000));
  TEST_ASSERT_FALSE(rt.update(1950, 30, 3500));
  TEST_ASSERT_TRUE(rt.update(1920, 30, 4000));
  TEST_ASSERT_FALSE(rt.update(4095, 0, 4100));

  TEST_ASSERT_EQUAL(LedMode::NO_MQTT_VIOLET, resolveLedMode(false, true, AlertState::CLEAR, true, 0));
  TEST_ASSERT_EQUAL(LedMode::NO_GPS_SCAN, resolveLedMode(true, false, AlertState::CLEAR, true, 0));
  TEST_ASSERT_EQUAL(LedMode::STALE_BLUE, resolveLedMode(true, true, AlertState::CLEAR, false, 0));
  TEST_ASSERT_EQUAL(LedMode::CLEAR_GREEN, resolveLedMode(true, true, AlertState::CLEAR, true, 0));
  TEST_ASSERT_EQUAL(LedMode::PENDING_YELLOW, resolveLedMode(true, true, AlertState::PENDING, true, 250));
  TEST_ASSERT_EQUAL(LedMode::CONFIRMED_RED_NEAR, resolveLedMode(true, true, AlertState::CONFIRMED, true, 280));
  TEST_ASSERT_EQUAL(LedMode::CONFIRMED_RED_EARLY, resolveLedMode(true, true, AlertState::CONFIRMED, true, 550));
}

void test_sim_track_moves_north() {
  SimTrack sim;
  double lat1, lon1, lat2, lon2;
  float hdg, spd;
  sim.step(0, lat1, lon1, hdg, spd);
  sim.step(5000, lat2, lon2, hdg, spd);
  TEST_ASSERT_TRUE(lat2 > lat1);
  TEST_ASSERT_FLOAT_WITHIN(5.0f, 0.0f, hdg);
  TEST_ASSERT_FLOAT_WITHIN(0.5f, SIM_DEFAULT_SPEED_KMH, spd);
}

void test_button_double_click_and_hold() {
  ButtonDebouncer deb;
  deb.init(true);
  // Single click: press at t=100, release at t=200 -> fires SHORT_RELEASE after doubleClickMs=380
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(false, 100, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(false, 135, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(true, 200, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(true, 235, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(true, 550, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::SHORT_RELEASE, deb.update(true, 620, true, 30, 3000, 380));

  // Double click within 380ms -> fires DOUBLE_CLICK on 2nd release
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(false, 1000, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(false, 1035, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(true, 1100, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(true, 1135, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(false, 1200, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(false, 1235, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(true, 1300, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::DOUBLE_CLICK, deb.update(true, 1335, true, 30, 3000, 380));

  // Long hold (3000ms) -> fires LONG_HOLD without SHORT_RELEASE on release
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(false, 2000, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(false, 2035, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::LONG_HOLD, deb.update(false, 5040, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(true, 5100, true, 30, 3000, 380));
  TEST_ASSERT_EQUAL(ButtonDebouncer::Event::NONE, deb.update(true, 5600, true, 30, 3000, 380));
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_heading_validity_and_expiry);
  RUN_TEST(test_button_safety_gate_default_and_tag);
  RUN_TEST(test_offline_queue_fifo_and_drop_oldest);
  RUN_TEST(test_hid_memory_once_and_mute);
  RUN_TEST(test_rain_hold_and_led_modes);
  RUN_TEST(test_sim_track_moves_north);
  RUN_TEST(test_button_double_click_and_hold);
  return UNITY_END();
}
