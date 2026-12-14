# Panduan Render MP4 1080p di Laptop ROG — KELANA Remotion 3D

Project ini menghasilkan video pameran **16:9 (`1920×1080`), 30 fps, durasi 45 detik (1.350 frame), Seamless Loop 100%** (frame akhir menyatu sempurna dengan frame awal saat diputar *loop* di VLC / Media Player).

## Cara Oper ke Laptop ROG (3 Langkah)
1. **Salin folder `kelana-remotion`** ke laptop ROG (**TANPA folder `node_modules`** dan tanpa `out` supaya ukuran file sangat kecil, < 1 MB — pastikan folder `public/sfx` ikut atau jalankan `npm run sfx`).
2. **Buka PowerShell di folder `kelana-remotion` pada laptop ROG**, lalu jalankan:
   ```powershell
   npm install
   npm run sfx
   ```
3. **Render video final `.mp4` 1080p:**
   - **Dengan SFX & ambient halus (Disarankan):**
     ```powershell
     npm run render:rog
     ```
     Output: `out/kelana-pameran-1080p.mp4`
   - **Versi tanpa suara (Silent):**
     ```powershell
     npm run render:silent
     ```
     Output: `out/kelana-pameran-silent-1080p.mp4`

> **Estimasi waktu di ROG:** ~1–3 menit untuk seluruh 1.350 frame.  
> Jika terjadi kendala WebGL di driver tertentu, ganti `--gl=angle` menjadi `--gl=vulkan` atau `--gl=swiftshader`.

## Cek Preview Interaktif di Browser (Opsional)
```powershell
npm run studio
```
Buka browser yang muncul otomatis untuk *scrubbing* timeline per frame secara langsung.

## Cara Putar Loop Saat Pameran
- Buka `out/kelana-pameran-1080p.mp4` di **VLC Media Player**.
- Tekan tombol **Loop (`L`)** sampai aktif *Repeat One*, lalu tekan **`F`** (Fullscreen).
- Karena Frame 0 dan Frame 1350 identik, video akan berputar terus-menerus tanpa patah!
