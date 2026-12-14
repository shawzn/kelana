#!/usr/bin/env node
/**
 * KELANA Local DNS-over-HTTPS (DoH) Proxy
 * Listens on 127.0.0.1:5053 (UDP & TCP) and forwards external DNS queries
 * over HTTPS (port 443) to Cloudflare (1.1.1.1) and Google (8.8.8.8).
 *
 * Purpose: Prevent Indonesian ISP transparent port-53 DNS hijacking
 * ("Mercusuar" / mercusuar.uzone.id) when the server is connected to the internet.
 * Zero external npm dependencies.
 */

'use strict';

const dgram = require('dgram');
const net = require('net');
const https = require('https');

const LISTEN_HOST = process.env.DOH_LISTEN_HOST || '127.0.0.1';
const LISTEN_PORT = Number(process.env.DOH_LISTEN_PORT || 5053);
const REQUEST_TIMEOUT_MS = Number(process.env.DOH_TIMEOUT_MS || 3500);

const UPSTREAMS = [
  { host: '1.1.1.1', port: 443, path: '/dns-query', servername: 'cloudflare-dns.com' },
  { host: '8.8.8.8', port: 443, path: '/dns-query', servername: 'dns.google' },
];

const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 32,
  keepAliveMsecs: 30000,
});

function querySingleUpstream(upstream, dnsPacket) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: upstream.host,
        port: upstream.port,
        path: upstream.path,
        method: 'POST',
        servername: upstream.servername,
        agent: httpsAgent,
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
          'Content-Type': 'application/dns-message',
          'Accept': 'application/dns-message',
          'Content-Length': dnsPacket.length,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          if (res.statusCode !== 200) {
            return reject(new Error(`HTTP ${res.statusCode} from ${upstream.host}`));
          }
          const body = Buffer.concat(chunks);
          if (body.length < 12) {
            return reject(new Error(`Invalid DNS response length from ${upstream.host}`));
          }
          resolve(body);
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Timeout querying ${upstream.host}`));
    });
    req.on('error', reject);
    req.write(dnsPacket);
    req.end();
  });
}

async function resolveViaDoh(dnsPacket) {
  let lastErr;
  for (const upstream of UPSTREAMS) {
    try {
      return await querySingleUpstream(upstream, dnsPacket);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('All DoH upstreams failed');
}

function buildServfail(queryPacket) {
  if (!Buffer.isBuffer(queryPacket) || queryPacket.length < 12) {
    return null;
  }
  const resp = Buffer.from(queryPacket);
  // Set QR=1 (response), preserve Opcode/RD, set RA=1 and RCODE=2 (SERVFAIL)
  resp[2] = (queryPacket[2] & 0x79) | 0x80;
  resp[3] = (queryPacket[3] & 0x00) | 0x82;
  // Zero answer/authority/additional counts
  resp.writeUInt16BE(0, 6);
  resp.writeUInt16BE(0, 8);
  resp.writeUInt16BE(0, 10);
  return resp;
}

const udpServer = dgram.createSocket('udp4');

udpServer.on('message', async (msg, rinfo) => {
  try {
    const response = await resolveViaDoh(msg);
    udpServer.send(response, rinfo.port, rinfo.address);
  } catch (_err) {
    const servfail = buildServfail(msg);
    if (servfail) {
      udpServer.send(servfail, rinfo.port, rinfo.address);
    }
  }
});

udpServer.on('error', (err) => {
  console.error(`[kelana-doh-proxy] UDP error: ${err.message}`);
  process.exit(1);
});

const tcpServer = net.createServer((socket) => {
  let buffer = Buffer.alloc(0);

  socket.on('data', async (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const msgLen = buffer.readUInt16BE(0);
      if (buffer.length < 2 + msgLen) {
        break;
      }
      const dnsQuery = buffer.subarray(2, 2 + msgLen);
      buffer = buffer.subarray(2 + msgLen);

      let dnsResponse;
      try {
        dnsResponse = await resolveViaDoh(dnsQuery);
      } catch (_err) {
        dnsResponse = buildServfail(dnsQuery);
      }

      if (dnsResponse && !socket.destroyed) {
        const framed = Buffer.allocUnsafe(2 + dnsResponse.length);
        framed.writeUInt16BE(dnsResponse.length, 0);
        dnsResponse.copy(framed, 2);
        socket.write(framed);
      }
    }
  });

  socket.on('error', () => {});
});

tcpServer.on('error', (err) => {
  console.error(`[kelana-doh-proxy] TCP error: ${err.message}`);
  process.exit(1);
});

udpServer.bind(LISTEN_PORT, LISTEN_HOST, () => {
  tcpServer.listen(LISTEN_PORT, LISTEN_HOST, () => {
    console.log(`[kelana-doh-proxy] Listening on ${LISTEN_HOST}:${LISTEN_PORT} (UDP+TCP -> DoH 443)`);
  });
});
