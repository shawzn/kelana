#pragma once
// Pure C++17 KELANA firmware logic (no Arduino/FreeRTOS dependencies).
// Shared between ESP32 firmware tasks and host unit tests (`pio test -e native`).

#include <ctype.h>
#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "config.h"

namespace kelana {

static constexpr double kPi = 3.14159265358979323846;
static constexpr double kEarthRadiusM = 6371000.0;

enum class ReportType : uint8_t {
  HALANGAN = 0,
  MACET = 1,
  GENANGAN = 2,
  HUJAN = 3,
  CLEAR = 4,
  TEST = 5,
};

inline const char* reportTypeStr(ReportType t) {
  switch (t) {
    case ReportType::HALANGAN: return "HALANGAN";
    case ReportType::MACET:    return "MACET";
    case ReportType::GENANGAN: return "GENANGAN";
    case ReportType::HUJAN:    return "HUJAN";
    case ReportType::CLEAR:    return "CLEAR";
    case ReportType::TEST:     return "TEST";
  }
  return "HALANGAN";
}

inline bool iequals(const char* a, const char* b) {
  if (!a || !b) return false;
  while (*a && *b) {
    if (toupper(static_cast<unsigned char>(*a)) != toupper(static_cast<unsigned char>(*b))) {
      return false;
    }
    ++a;
    ++b;
  }
  return *a == '\0' && *b == '\0';
}

inline bool parseReportType(const char* s, ReportType& out) {
  if (iequals(s, "HALANGAN") || iequals(s, "INSIDEN")) { out = ReportType::HALANGAN; return true; }
  if (iequals(s, "MACET"))    { out = ReportType::MACET;    return true; }
  if (iequals(s, "GENANGAN")) { out = ReportType::GENANGAN; return true; }
  if (iequals(s, "HUJAN"))    { out = ReportType::HUJAN;    return true; }
  if (iequals(s, "CLEAR") || iequals(s, "AMAN")) { out = ReportType::CLEAR; return true; }
  if (iequals(s, "TEST"))     { out = ReportType::TEST;     return true; }
  return false;
}

enum class AlertState : uint8_t {
  NONE = 0,
  CLEAR = 1,
  PENDING = 2,
  CONFIRMED = 3,
};

inline AlertState parseAlertState(const char* s) {
  if (iequals(s, "CLEAR"))     return AlertState::CLEAR;
  if (iequals(s, "PENDING"))   return AlertState::PENDING;
  if (iequals(s, "CONFIRMED")) return AlertState::CONFIRMED;
  return AlertState::NONE;
}

inline const char* alertStateStr(AlertState s) {
  switch (s) {
    case AlertState::CLEAR:     return "CLEAR";
    case AlertState::PENDING:   return "PENDING";
    case AlertState::CONFIRMED: return "CONFIRMED";
    case AlertState::NONE:      return "NONE";
  }
  return "NONE";
}

inline float normalizeDeg(float deg) {
  float d = fmodf(deg, 360.0f);
  if (d < 0.0f) d += 360.0f;
  return d;
}

// ---------- Debouncer (active-low INPUT_PULLUP) ----------
struct ButtonDebouncer {
  enum class Event : uint8_t { NONE, PRESSED, SHORT_RELEASE, DOUBLE_CLICK, LONG_HOLD };

  bool lastRaw = true;
  bool stable = true;
  uint32_t lastEdgeMs = 0;
  uint32_t pressStartMs = 0;
  bool longFired = false;
  bool pendingSingle = false;
  uint32_t lastReleaseMs = 0;

  void init(bool rawHigh) {
    lastRaw = stable = rawHigh;
    lastEdgeMs = pressStartMs = lastReleaseMs = 0;
    longFired = false;
    pendingSingle = false;
  }

  // emitOnRelease=false: fires PRESSED immediately upon debounced down-edge (fast hazard buttons).
  // emitOnRelease=true:  fires LONG_HOLD at longMs, DOUBLE_CLICK on 2nd short release within
  //                      doubleClickMs (when > 0), or SHORT_RELEASE otherwise (SW6).
  Event update(bool rawHigh, uint32_t nowMs, bool emitOnRelease = false,
               uint32_t debounceMs = BUTTON_DEBOUNCE_MS,
               uint32_t longMs = BUTTON_LONG_PRESS_MS,
               uint32_t doubleClickMs = 0) {
    if (rawHigh != lastRaw) {
      lastRaw = rawHigh;
      lastEdgeMs = nowMs;
    }
    if ((nowMs - lastEdgeMs) >= debounceMs && rawHigh != stable) {
      stable = rawHigh;
      if (!stable) {
        pressStartMs = nowMs;
        longFired = false;
        if (!emitOnRelease) return Event::PRESSED;
      } else {
        if (emitOnRelease && !longFired) {
          if (doubleClickMs > 0) {
            if (pendingSingle && (nowMs - lastReleaseMs) <= doubleClickMs) {
              pendingSingle = false;
              return Event::DOUBLE_CLICK;
            }
            pendingSingle = true;
            lastReleaseMs = nowMs;
            return Event::NONE;
          }
          return Event::SHORT_RELEASE;
        }
      }
    }
    if (!stable && emitOnRelease && !longFired && (nowMs - pressStartMs) >= longMs) {
      longFired = true;
      pendingSingle = false;
      return Event::LONG_HOLD;
    }
    if (emitOnRelease && doubleClickMs > 0 && pendingSingle && stable &&
        (nowMs - lastReleaseMs) > doubleClickMs) {
      pendingSingle = false;
      return Event::SHORT_RELEASE;
    }
    return Event::NONE;
  }
};

// ---------- Rain hold filter ----------
struct RainTracker {
  bool wetRaw = false;
  bool confirmedRain = false;
  uint32_t wetSinceMs = 0;

  bool update(int adcAvg, int adcSpread, uint32_t nowMs) {
    bool isWet = false;
    if (adcSpread < RAIN_ADC_MAX_SPREAD) {
      isWet = RAIN_WET_IS_LOW ? (adcAvg < RAIN_ADC_THRESHOLD) : (adcAvg > RAIN_ADC_THRESHOLD);
    }
    if (isWet) {
      if (!wetRaw) {
        wetRaw = true;
        wetSinceMs = nowMs;
      }
      if ((nowMs - wetSinceMs) >= RAIN_HOLD_MS) {
        confirmedRain = true;
      }
    } else {
      wetRaw = false;
      confirmedRain = false;
    }
    return confirmedRain;
  }
};

// ---------- Heading validity tracker ----------
struct HeadingTracker {
  bool hasValid = false;
  float lastHdg = 0.0f;
  uint32_t lastMs = 0;

  void update(bool fix, float spdKmh, float courseDeg, uint32_t nowMs) {
    if (fix && spdKmh >= HEADING_VALID_MIN_SPEED_KMH && isfinite(courseDeg)) {
      lastHdg = normalizeDeg(courseDeg);
      lastMs = nowMs;
      hasValid = true;
    }
  }

  bool get(uint32_t nowMs, float& outDeg) const {
    if (!hasValid) return false;
    if ((nowMs - lastMs) > static_cast<uint32_t>(HEADING_MAX_AGE_S) * 1000UL) return false;
    outDeg = lastHdg;
    return true;
  }
};

// ---------- Report payload struct (POD, zero heap) ----------
struct ReportItem {
  uint32_t seq = 0;
  ReportType type = ReportType::HALANGAN;
  double lat = 0.0;
  double lon = 0.0;
  float hdg = 0.0f;
  bool hasHdg = false;
  float spd = 0.0f;
  bool rain = false;
  bool sim = false;
  bool queued = false;
  uint32_t ts = 0;
  uint32_t upMs = 0;
};

// ---------- Safety gate for physical buttons ----------
struct ButtonGate {
  enum class Decision : uint8_t { REJECT, SEND_NOW, TAGGED };

  bool hasTag = false;
  ReportItem tagged{};

  Decision onPress(const ReportItem& candidate, bool fix, bool tagWhileMoving = TAG_WHILE_MOVING) {
    if (!fix) return Decision::REJECT;
    if (candidate.spd <= BUTTON_MAX_SPEED_KMH) {
      return Decision::SEND_NOW;
    }
    if (tagWhileMoving) {
      tagged = candidate;
      hasTag = true;
      return Decision::TAGGED;
    }
    return Decision::REJECT;
  }

  bool flushTagIfStopped(bool fix, float spdKmh, ReportItem& out) {
    if (hasTag && fix && spdKmh <= BUTTON_MAX_SPEED_KMH) {
      out = tagged;
      hasTag = false;
      return true;
    }
    return false;
  }
};

// ---------- Fixed-capacity FIFO offline report queue ----------
class OfflineReportQueue {
 public:
  // Returns true if pushed cleanly; false if full and oldest entry was dropped.
  bool push(const ReportItem& item) {
    bool clean = true;
    if (count_ == QUEUE_MAX) {
      head_ = (head_ + 1) % QUEUE_MAX;
      --count_;
      ++dropped_;
      clean = false;
    }
    size_t tail = (head_ + count_) % QUEUE_MAX;
    buf_[tail] = item;
    ++count_;
    return clean;
  }

  ReportItem* peek() {
    return count_ == 0 ? nullptr : &buf_[head_];
  }

  const ReportItem* peek() const {
    return count_ == 0 ? nullptr : &buf_[head_];
  }

  void pop() {
    if (count_ == 0) return;
    head_ = (head_ + 1) % QUEUE_MAX;
    --count_;
  }

  void markAllQueued() {
    for (size_t i = 0; i < count_; ++i) {
      buf_[(head_ + i) % QUEUE_MAX].queued = true;
    }
  }

  size_t size() const { return count_; }
  bool empty() const { return count_ == 0; }
  uint32_t dropped() const { return dropped_; }

 private:
  ReportItem buf_[QUEUE_MAX]{};
  size_t head_ = 0;
  size_t count_ = 0;
  uint32_t dropped_ = 0;
};

// ---------- Buzzer once-per-hid + local mute memory ----------
class HidMemory {
 public:
  bool shouldBuzz(const char* hid) {
    if (!hid || hid[0] == '\0') return false;
    if (muted_[0] != '\0' && strcmp(muted_, hid) == 0) return false;
    for (size_t i = 0; i < count_; ++i) {
      if (strcmp(seen_[i], hid) == 0) return false;
    }
    strncpy(seen_[next_], hid, kMaxLen - 1);
    seen_[next_][kMaxLen - 1] = '\0';
    next_ = (next_ + 1) % ALERT_HID_MEMORY;
    if (count_ < ALERT_HID_MEMORY) ++count_;
    return true;
  }

  void mute(const char* hid) {
    if (!hid) { muted_[0] = '\0'; return; }
    strncpy(muted_, hid, kMaxLen - 1);
    muted_[kMaxLen - 1] = '\0';
  }

  void clearMute() { muted_[0] = '\0'; }
  const char* mutedHid() const { return muted_; }

 private:
  static constexpr size_t kMaxLen = 20;
  char seen_[ALERT_HID_MEMORY][kMaxLen]{};
  char muted_[kMaxLen]{};
  size_t next_ = 0;
  size_t count_ = 0;
};

// ---------- LED state resolver (supports 1-zone & 2-zone dist) ----------
enum class LedMode : uint8_t {
  STALE_BLUE = 0,
  CLEAR_GREEN = 1,
  PENDING_YELLOW = 2,
  CONFIRMED_RED_NEAR = 3,
  CONFIRMED_RED_EARLY = 4,
  NO_MQTT_VIOLET = 5,
  NO_GPS_SCAN = 6,
};

inline LedMode resolveLedMode(bool mqttConnected, bool gpsFix, AlertState alertState,
                              bool alertFresh, int distM) {
  if (!mqttConnected) {
    return LedMode::NO_MQTT_VIOLET;
  }
  if (!gpsFix) {
    return LedMode::NO_GPS_SCAN;
  }
  if (!alertFresh || alertState == AlertState::NONE) {
    return LedMode::STALE_BLUE;
  }
  switch (alertState) {
    case AlertState::CONFIRMED:
      return (distM > ALERT_NEAR_RADIUS_M) ? LedMode::CONFIRMED_RED_EARLY
                                           : LedMode::CONFIRMED_RED_NEAR;
    case AlertState::PENDING:
      return LedMode::PENDING_YELLOW;
    case AlertState::CLEAR:
    default:
      return LedMode::CLEAR_GREEN;
  }
}

// ---------- Geo helpers + runtime polyline SIM_MODE track ----------
struct LatLon {
  double lat;
  double lon;
};

inline double haversineM(double lat1, double lon1, double lat2, double lon2) {
  const double dLat = (lat2 - lat1) * kPi / 180.0;
  const double dLon = (lon2 - lon1) * kPi / 180.0;
  const double rLat1 = lat1 * kPi / 180.0;
  const double rLat2 = lat2 * kPi / 180.0;
  const double a = sin(dLat * 0.5) * sin(dLat * 0.5) +
                   cos(rLat1) * cos(rLat2) * sin(dLon * 0.5) * sin(dLon * 0.5);
  return 2.0 * kEarthRadiusM * atan2(sqrt(a), sqrt(1.0 - a));
}

inline float bearingDeg(double lat1, double lon1, double lat2, double lon2) {
  const double rLat1 = lat1 * kPi / 180.0;
  const double rLat2 = lat2 * kPi / 180.0;
  const double dLon = (lon2 - lon1) * kPi / 180.0;
  const double y = sin(dLon) * cos(rLat2);
  const double x = cos(rLat1) * sin(rLat2) - sin(rLat1) * cos(rLat2) * cos(dLon);
  return normalizeDeg(static_cast<float>(atan2(y, x) * 180.0 / kPi));
}

class SimTrack {
 public:
  SimTrack() { loadPreset("merr_utara"); }

  bool loadPreset(const char* name) {
    // Default Surabaya corridors matching docs/team-sync-final-spec.md
    if (iequals(name, "merr_selatan")) {
      static constexpr LatLon kPts[] = {
          {-7.2750, 112.7812}, {-7.2820, 112.7812}, {-7.2890, 112.7812}, {-7.2960, 112.7812}};
      setTrack("merr_selatan", kPts, 4, SIM_DEFAULT_SPEED_KMH, 0.0f, true);
      return true;
    }
    if (iequals(name, "its_kertajaya") || iequals(name, "its_kertajaya_barat")) {
      static constexpr LatLon kPts[] = {
          {-7.2768, 112.7945}, {-7.2782, 112.7810}, {-7.2795, 112.7650}, {-7.2802, 112.7520}};
      setTrack("its_kertajaya_barat", kPts, 4, SIM_DEFAULT_SPEED_KMH, 0.0f, true);
      return true;
    }
    // Default fallback: MERR northbound
    static constexpr LatLon kMerr[] = {
        {-7.2960, 112.7809}, {-7.2890, 112.7809}, {-7.2820, 112.7809}, {-7.2750, 112.7809}};
    setTrack("merr_utara", kMerr, 4, SIM_DEFAULT_SPEED_KMH, 0.0f, true);
    return iequals(name, "merr_utara") || iequals(name, "default");
  }

  void setTrack(const char* name, const LatLon* pts, size_t n, float speedKmh,
                float startM = 0.0f, bool loopTrack = true) {
    if (!pts || n < 2) return;
    if (n > SIM_MAX_POINTS) n = SIM_MAX_POINTS;
    strncpy(name_, name ? name : "custom", sizeof(name_) - 1);
    name_[sizeof(name_) - 1] = '\0';
    count_ = n;
    totalLenM_ = 0.0;
    for (size_t i = 0; i < count_; ++i) {
      pts_[i] = pts[i];
      if (i > 0) {
        segLen_[i - 1] = haversineM(pts_[i - 1].lat, pts_[i - 1].lon, pts_[i].lat, pts_[i].lon);
        totalLenM_ += segLen_[i - 1];
      }
    }
    speedKmh_ = speedKmh < 0.0f ? 0.0f : speedKmh;
    loop_ = loopTrack;
    paused_ = false;
    distM_ = (startM >= 0.0f && startM < totalLenM_) ? startM : 0.0;
    nextStopM_ = distM_ + SIM_STOP_INTERVAL_M;
    stopRemainMs_ = 0;
  }

  void setSpeed(float speedKmh) { speedKmh_ = speedKmh < 0.0f ? 0.0f : speedKmh; }
  void setPaused(bool p) { paused_ = p; }
  bool isPaused() const { return paused_; }
  void setAutoStop(bool enabled) { autoStop_ = enabled; }
  const char* name() const { return name_; }
  float speedKmh() const { return speedKmh_; }
  double distanceM() const { return distM_; }
  size_t pointCount() const { return count_; }

  void step(uint32_t dtMs, double& outLat, double& outLon, float& outHdg, float& outSpd) {
    if (count_ < 2 || totalLenM_ < 1.0) {
      outLat = -7.2960; outLon = 112.7809; outHdg = 0.0f; outSpd = 0.0f;
      return;
    }
    bool stopped = paused_ || speedKmh_ <= 0.1f;
    if (!stopped && stopRemainMs_ > 0) {
      stopRemainMs_ = (dtMs >= stopRemainMs_) ? 0 : (stopRemainMs_ - dtMs);
      stopped = true;
    }
    if (!stopped) {
      const double stepM = (static_cast<double>(speedKmh_) / 3.6) * (static_cast<double>(dtMs) / 1000.0);
      distM_ += stepM;
      if (autoStop_ && distM_ >= nextStopM_) {
        stopRemainMs_ = SIM_STOP_HOLD_MS;
        nextStopM_ = distM_ + SIM_STOP_INTERVAL_M;
      }
      if (distM_ >= totalLenM_) {
        if (loop_) {
          distM_ = fmod(distM_, totalLenM_);
          nextStopM_ = distM_ + SIM_STOP_INTERVAL_M;
        } else {
          distM_ = totalLenM_;
          stopped = true;
        }
      }
    }

    // Locate active segment
    double acc = 0.0;
    size_t seg = 0;
    for (; seg + 1 < count_ - 1; ++seg) {
      if (acc + segLen_[seg] >= distM_) break;
      acc += segLen_[seg];
    }
    const double len = segLen_[seg] > 0.001 ? segLen_[seg] : 1.0;
    double frac = (distM_ - acc) / len;
    if (frac < 0.0) frac = 0.0;
    if (frac > 1.0) frac = 1.0;

    outLat = pts_[seg].lat + (pts_[seg + 1].lat - pts_[seg].lat) * frac;
    outLon = pts_[seg].lon + (pts_[seg + 1].lon - pts_[seg].lon) * frac;
    outHdg = bearingDeg(pts_[seg].lat, pts_[seg].lon, pts_[seg + 1].lat, pts_[seg + 1].lon);
    outSpd = stopped ? 0.0f : speedKmh_;
  }

 private:
  char name_[32] = "merr_utara";
  LatLon pts_[SIM_MAX_POINTS]{};
  double segLen_[SIM_MAX_POINTS]{};
  size_t count_ = 0;
  double totalLenM_ = 0.0;
  double distM_ = 0.0;
  double nextStopM_ = SIM_STOP_INTERVAL_M;
  uint32_t stopRemainMs_ = 0;
  float speedKmh_ = SIM_DEFAULT_SPEED_KMH;
  bool loop_ = true;
  bool paused_ = false;
  bool autoStop_ = false;  // pause via `sim pause` or cmd speed_kmh=0; can enable periodic stops
};

}  // namespace kelana
