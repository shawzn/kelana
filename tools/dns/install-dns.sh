#!/usr/bin/env bash
set -euo pipefail

# Installer for KELANA Local Dynamic DNS + Anti-Mercusuar DoH Proxy + Caddy HTTP Portal
# Usage: sudo bash /home/plutohxm/kelana-repo/tools/dns/install-dns.sh

if [ "$(id -u)" -ne 0 ]; then
  echo "Jalankan sebagai root: sudo bash $0" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "=== [1/6] Memasang script ke /opt/kelana/tools/ ==="
mkdir -p /opt/kelana/tools
install -m 0755 "${SCRIPT_DIR}/kelana-doh-proxy.js" /opt/kelana/tools/kelana-doh-proxy.js
install -m 0755 "${SCRIPT_DIR}/kelana-sync-ip.sh" /opt/kelana/tools/kelana-sync-ip.sh

echo "=== [2/6] Memasang systemd service & timer ==="
install -m 0644 "${SCRIPT_DIR}/kelana-doh-proxy.service" /etc/systemd/system/kelana-doh-proxy.service
install -m 0644 "${SCRIPT_DIR}/kelana-sync-ip.service" /etc/systemd/system/kelana-sync-ip.service
install -m 0644 "${SCRIPT_DIR}/kelana-sync-ip.timer" /etc/systemd/system/kelana-sync-ip.timer

systemctl daemon-reload
systemctl enable --now kelana-doh-proxy.service
systemctl enable --now kelana-sync-ip.service
systemctl enable --now kelana-sync-ip.timer

echo "=== [3/6] Memasang hook event-driven DHCP (NetworkManager & ifupdown) ==="
if [ -d /etc/NetworkManager/dispatcher.d ]; then
  install -m 0755 "${SCRIPT_DIR}/99-kelana-sync-ip.nm" /etc/NetworkManager/dispatcher.d/99-kelana-sync-ip
fi
if [ -d /etc/network/if-up.d ]; then
  install -m 0755 "${SCRIPT_DIR}/kelana-sync-ip.ifupdown" /etc/network/if-up.d/kelana-sync-ip
fi
if [ -d /etc/network/if-post-down.d ]; then
  install -m 0755 "${SCRIPT_DIR}/kelana-sync-ip.ifupdown" /etc/network/if-post-down.d/kelana-sync-ip
fi

echo "=== [4/6] Menjalankan sinkronisasi DNS lokal awal (kelana.com + kelana.local) ==="
for _ in 1 2 3 4 5 6 7 8 9 10; do
  ss -lun 2>/dev/null | grep -q "127.0.0.1:5053 " && break
  sleep 0.2
done
/opt/kelana/tools/kelana-sync-ip.sh
systemctl enable --now dnsmasq

echo "=== [5/6] Memperbarui Caddyfile untuk http://kelana.com ==="
if [ -f /etc/caddy/Caddyfile ]; then
  cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak.$(date +%Y%m%d%H%M%S)"
fi
install -m 0644 "${SCRIPT_DIR}/Caddyfile" /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile
systemctl enable --now caddy
systemctl reload caddy || systemctl restart caddy

echo "=== [6/6] Membuka firewall UFW hanya untuk jaringan lokal (LAN & Wi-Fi RFC1918) ==="
if command -v ufw >/dev/null 2>&1; then
  for subnet in 192.168.0.0/16 10.0.0.0/8 172.16.0.0/12; do
    ufw allow from "$subnet" to any port 53 proto udp >/dev/null 2>&1 || true
    ufw allow from "$subnet" to any port 53 proto tcp >/dev/null 2>&1 || true
    ufw allow from "$subnet" to any port 80 proto tcp >/dev/null 2>&1 || true
    ufw allow from "$subnet" to any port 1880 proto tcp >/dev/null 2>&1 || true
    ufw allow from "$subnet" to any port 1883 proto tcp >/dev/null 2>&1 || true
    ufw allow from "$subnet" to any port 9001 proto tcp >/dev/null 2>&1 || true
  done
fi

echo ""
echo "SELESAI! Ringkasan status:"
systemctl --no-pager --full status kelana-doh-proxy dnsmasq caddy | grep -E 'Loaded:|Active:|kelana-doh-proxy|dnsmasq|caddy' || true
echo ""
echo "Konfigurasi DNS aktif (/etc/dnsmasq.d/kelana.conf):"
cat /etc/dnsmasq.d/kelana.conf
echo ""
echo "Mapping host aktif (/etc/kelana-dns.hosts):"
cat /etc/kelana-dns.hosts
