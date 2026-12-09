# KELANA — Sistem Telemetri & Peringatan Kondisi Jalan Real-Time

**KELANA** adalah platform pemantauan kondisi lalu lintas, genangan banjir, cuaca hujan, dan insiden jalan secara *real-time* yang menghubungkan unit IoT pengendara (ESP32) dengan portal informasi publik dan dashboard operasional dinas.

---

## Arsitektur Sistem

Sistem berjalan penuh secara terpusat di atas **Node.js Orchestrator** tanpa perantara *flow engine* eksternal (seperti Node-RED), berkomunikasi langsung dengan perangkat lapangan melalui broker MQTT:

```text
[Unit ESP32 Pengendara] ──(MQTT :1883)──> [Mosquitto Broker]
                                                │
                                                ▼
                                     [Node.js Server (:1880)]
                                      ├── Spatial & Trust Engine
                                      ├── Route & Cone Alerting
                                      └── Simulation Module
                                                │
                       ┌────────────────────────┼────────────────────────┐
                       ▼                        ▼                        ▼
              [InfluxDB v2 Cloud]      [Web Portal & Dinas]     [Local JSONL & Tile]
             (Historian Utama)          (SSE Real-Time UI)        (Backup Otomatis)
```

### Komponen Utama

1. **MQTT Broker (`mosquitto.conf`)**
   * Menangani koneksi TCP (`1883`) dari perangkat fisik ESP32 untuk pertukaran topik telemetri posisi (`pos`), laporan kondisi (`report`), status perangkat (`status`), serta umpan balik peringatan (`ack`, `alert`, `cmd`).
2. **Backend Orchestrator (`local-server.js`)**
   * **Spatial & Trust Engine:** Menggabungkan laporan sejenis dalam radius `50m` dan toleransi arah `50°`. Laporan tunggal berstatus `PENDING` (50%) dan naik menjadi `CONFIRMED` (100%) saat skor mencapai ambang `2.0` (dari 2 pelapor independen atau tambahan bobot sensor hujan otomatis `+0.5`).
   * **Route-Aware & Directional Cone Alerting:** Menghitung jarak bahaya ke depan di sepanjang rute favorit untuk kendali strip 8-LED stang dan arah belok (`KANAN` / `KIRI` / `LURUS`), serta menerapkan koridor kerucut arah (`nearRadiusM: 400m`, `maxCrossTrackM: 75m`) agar pengendara di jalur berlawanan tidak terkena *false alarm*.
   * **Historian Utama & Backup Otomatis:** Mencatat seluruh telemetri dan insiden ke **InfluxDB v2** (*bucket* `kelana_incidents` dan `kelana_telemetry`), sementara file lokal `history.jsonl` dan *tile cache* peta ArcGIS berperan sebagai cadangan (*backup*) otomatis apabila koneksi database atau internet terputus.
3. **Web Portal Publik & Panel Dinas (`index.html`, `app.js`, `styles.css`)**
   * **Peta Publik:** Menampilkan kondisi jalan *real-time* di wilayah Surabaya dengan filter kategori (`Insiden`, `Macet`, `Genangan`, `Hujan`), ringkasan kejadian per kecamatan, serta perlindungan privasi tanpa menampilkan titik GPS individu pengendara.
   * **Panel Dinas:** Memantau lokasi unit aktif, visualisasi radius zona bahaya, pratinjau status 8-LED perangkat, grafik analitik kondisi jalan (Chart.js), ekspor laporan riwayat ke format CSV, serta kontrol pengujian simulasi.

---

## Struktur Repositori

```text
kelana/
├── mosquitto.conf      # Konfigurasi broker MQTT (TCP 1883 & WS 9001)
├── local-server.js     # Server utama Node.js (MQTT, Trust Engine, SSE, Simulator)
├── index.html          # Antarmuka Web Portal Publik & Panel Dinas
├── app.js              # Logika peta Leaflet, SSE client, Chart.js, & Route Generator
├── styles.css          # Stylesheet antarmuka utama
├── package.json        # Daftar dependensi Node.js
└── README.md           # Dokumentasi proyek
```

---

## Skema Topik MQTT

| Topik | Arah | Fungsi |
| :--- | :--- | :--- |
| `kelana/<device_id>/pos` | ESP32 $\rightarrow$ Server | Mengirim telemetri koordinat GPS, kecepatan, dan arah (*heading*) secara berkala. |
| `kelana/<device_id>/report` | ESP32 $\rightarrow$ Server | Mengirim laporan kondisi jalan dari tombol pengendara atau sensor hujan otomatis. |
| `kelana/<device_id>/status` | ESP32 $\rightarrow$ Server | Status koneksi perangkat (*online*/*offline* via LWT). |
| `kelana/<device_id>/ack` | Server $\rightarrow$ ESP32 | Konfirmasi bahwa laporan perangkat telah diterima dan diproses server. |
| `kelana/<device_id>/alert` | Server $\rightarrow$ ESP32 | Mengirim peringatan dini bahaya di depan beserta instruksi pola 8-LED stang. |
| `kelana/<device_id>/cmd` | Server $\rightarrow$ ESP32 | Perintah konfigurasi atau pembaruan rute dari server ke perangkat. |

---

## Cara Menjalankan Sistem

### 1. Prasyarat
* **Node.js** (v18 atau lebih baru)
* **Eclipse Mosquitto** (MQTT Broker)
* **InfluxDB v2** (opsional untuk penyimpanan historis terpusat; sistem otomatis beralih ke *backup* lokal jika tidak aktif)

### 2. Konfigurasi Environment
Atur variabel lingkungan berikut sebelum menjalankan server (atau sesuaikan di konfigurasi service):

```bash
export PORT=1880
export MQTT_URL="mqtt://127.0.0.1:1883"
export INFLUX_URL="[http://127.0.0.1:8086](http://127.0.0.1:8086)"
export INFLUX_TOKEN="your-influx-token"
export INFLUX_ORG="kelana"
export INFLUX_BUCKET_INCIDENTS="kelana_incidents"
export INFLUX_BUCKET_TELEMETRY="kelana_telemetry"
```

### 3. Menjalankan Broker & Server
```bash
# Jalankan Mosquitto dengan konfigurasi proyek
mosquitto -c mosquitto.conf -d

# Install dependensi & jalankan server utama Node.js
npm install
node local-server.js
```

Akses portal web melalui browser di `http://localhost:1880` atau melalui domain tunnel yang terhubung ke server.

---

## Panduan Pengujian & Simulasi

Untuk menguji alur validasi laporan dan peringatan LED tanpa harus membawa perangkat fisik ke lapangan, sistem menyediakan modul simulasi terintegrasi di dalam **Panel Dinas**:

1. **Skenario Pengujian Otomatis (`s1` – `s7`)**
   * Buka tab **Panel Dinas** pada antarmuka web, lalu pilih skenario pengujian pada bagian *Simulator* (misalnya `s1_insiden_2dev` untuk menguji validasi 2 pelapor, `s3_hujan_auto` untuk sensor hujan otomatis, `s5_lawan_arah` untuk memastikan jalur berlawanan tidak memicu *false alarm*, atau `s7_kota_surabaya` untuk simulasi kepadatan lintas koridor).
   * Klik **Mulai Simulasi** untuk mengamati pergerakan unit virtual, perubahan status laporan dari `PENDING` menjadi `CONFIRMED`, serta pratinjau nyala 8-LED secara langsung.
2. **Generator Rute Simulasi**
   * Gunakan fitur **Generator Rute Simulasi** pada Panel Dinas untuk menyusun jalur pengujian kustom di atas peta menggunakan *routing* jalan otomatis (OSRM) atau *polyline* Google Maps, lalu jalankan unit virtual mengikuti rute tersebut.

