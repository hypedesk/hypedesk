// SPDX-License-Identifier: AGPL-3.0-only
// Draws the official Alert Box's default media from code, so every byte is original and MIT
// (#281, moved by #312). Usage: bun scripts/alert-box-assets.ts
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const dir = join(import.meta.dirname, "../widgets/alert-box/assets");

/** A 5-point star with a soft edge, 128×128 RGBA. */
function starPng(size = 128): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = (crcTable[(c ^ b) & 0xff] as number) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  // Star outline: radius alternates between outer and inner every 36°.
  const radius = (a: number) => {
    const t = (((a / (Math.PI / 5)) % 2) + 2) % 2;
    const k = t < 1 ? t : 2 - t;
    return size * (0.46 - 0.27 * k);
  };
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - size / 2;
      const dy = y + 0.5 - size / 2;
      const d = Math.hypot(dx, dy);
      const edge = radius(Math.atan2(dx, -dy)) - d;
      const alpha = Math.max(0, Math.min(1, edge / 2));
      const i = y * (size * 4 + 1) + 1 + x * 4;
      raw[i] = 255;
      raw[i + 1] = Math.round(200 - (d / size) * 120);
      raw[i + 2] = 40;
      raw[i + 3] = Math.round(alpha * 255);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Two rising notes with a decay, 8-bit mono WAV at 11025 Hz. */
function chimeWav(rate = 11025, seconds = 0.6): Buffer {
  const n = Math.round(rate * seconds);
  const data = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const f = t < 0.15 ? 880 : 1320;
    const env = Math.exp(-(t < 0.15 ? t : t - 0.15) * 8);
    data[i] = Math.round(128 + 90 * env * Math.sin(2 * Math.PI * f * t));
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "ascii");
  h.writeUInt32LE(36 + n, 4);
  h.write("WAVEfmt ", 8, "ascii");
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate, 28);
  h.writeUInt16LE(1, 32);
  h.writeUInt16LE(8, 34);
  h.write("data", 36, "ascii");
  h.writeUInt32LE(n, 40);
  return Buffer.concat([h, data]);
}

writeFileSync(join(dir, "star.png"), starPng());
writeFileSync(join(dir, "chime.wav"), chimeWav());
