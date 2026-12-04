// SPDX-License-Identifier: AGPL-3.0-only
// Minimal read-only LevelDB reader: the write-ahead `.log` files and the `.ldb` tables, with Snappy
// blocks. Written from the public format docs, no code copied:
//   https://github.com/google/leveldb/blob/main/doc/log_format.md
//   https://github.com/google/leveldb/blob/main/doc/table_format.md
//   https://github.com/google/snappy/blob/main/format_description.txt
// ponytail: no CRC checks and no MANIFEST; a damaged file is skipped and the newest sequence number wins.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

type Entry = { seq: number; value: Buffer | null };

class Reader {
  constructor(
    readonly buf: Buffer,
    public pos = 0,
  ) {}
  varint(): number {
    let result = 0;
    for (let shift = 0; shift < 64; shift += 7) {
      const b = this.buf[this.pos++];
      if (b === undefined) throw new RangeError("Truncated varint");
      result += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return result;
    }
    throw new RangeError("Bad varint");
  }
  bytes(n: number): Buffer {
    if (this.pos + n > this.buf.length) throw new RangeError("Truncated data");
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
}

export function snappyDecompress(input: Buffer): Buffer {
  const r = new Reader(input);
  const out = Buffer.alloc(r.varint());
  let o = 0;
  while (r.pos < input.length) {
    const tag = r.bytes(1)[0] ?? 0;
    let len: number;
    let offset: number;
    if ((tag & 3) === 0) {
      len = tag >> 2;
      if (len >= 60) len = r.bytes(len - 59).readUIntLE(0, len - 59);
      r.bytes(len + 1).copy(out, o);
      o += len + 1;
      continue;
    }
    if ((tag & 3) === 1) {
      len = ((tag >> 2) & 7) + 4;
      offset = ((tag >> 5) << 8) | (r.bytes(1)[0] ?? 0);
    } else {
      len = (tag >> 2) + 1;
      offset = (tag & 3) === 2 ? r.bytes(2).readUInt16LE(0) : r.bytes(4).readUInt32LE(0);
    }
    if (offset === 0 || offset > o || o + len > out.length) throw new RangeError("Bad Snappy copy");
    for (let i = 0; i < len; i++, o++) out[o] = out[o - offset] ?? 0;
  }
  if (o !== out.length) throw new RangeError("Bad Snappy length");
  return out;
}

function put(into: Map<string, Entry>, key: Buffer, seq: number, value: Buffer | null) {
  const k = key.toString("latin1");
  const prev = into.get(k);
  if (!prev || prev.seq <= seq) into.set(k, { seq, value: value && Buffer.from(value) });
}

/** Write-ahead log: 32 KiB blocks of records, each record a WriteBatch. */
function readLog(buf: Buffer, into: Map<string, Entry>) {
  const BLOCK = 32768;
  let pos = 0;
  let pending: Buffer[] = [];
  while (pos + 7 <= buf.length) {
    if (BLOCK - (pos % BLOCK) < 7) {
      pos += BLOCK - (pos % BLOCK);
      continue;
    }
    const len = buf.readUInt16LE(pos + 4);
    const type = buf[pos + 6];
    if (type === 0 || pos + 7 + len > buf.length) break; // preallocated zeros or truncated tail
    const data = buf.subarray(pos + 7, pos + 7 + len);
    pos += 7 + len;
    if (type === 1) pending = [data];
    else if (type === 2) pending = [data];
    else pending.push(data);
    if (type !== 1 && type !== 4) continue;
    const batch = new Reader(Buffer.concat(pending));
    pending = [];
    let seq = Number(batch.bytes(8).readBigUInt64LE(0));
    const count = batch.bytes(4).readUInt32LE(0);
    for (let i = 0; i < count; i++, seq++) {
      const tag = batch.bytes(1)[0];
      const key = batch.bytes(batch.varint());
      put(into, key, seq, tag === 1 ? batch.bytes(batch.varint()) : null);
    }
  }
}

/** Sorted table: footer → index block → data blocks; keys are user key + 8-byte (seq << 8 | type). */
function readTable(buf: Buffer, into: Map<string, Entry>) {
  const footer = new Reader(buf, buf.length - 48);
  footer.varint(); // metaindex offset
  footer.varint(); // metaindex size
  const index = { offset: footer.varint(), size: footer.varint() };
  const block = ({ offset, size }: { offset: number; size: number }) => {
    const raw = buf.subarray(offset, offset + size);
    const type = buf[offset + size];
    if (type === 1) return snappyDecompress(raw);
    if (type === 0) return raw;
    throw new RangeError(`Unknown block compression ${type}`);
  };
  const entries = (b: Buffer) => {
    const restarts = b.readUInt32LE(b.length - 4);
    const end = b.length - 4 - 4 * restarts;
    const r = new Reader(b);
    const out: [Buffer, Buffer][] = [];
    let last = Buffer.alloc(0);
    while (r.pos < end) {
      const shared = r.varint();
      const unshared = r.varint();
      const valueLen = r.varint();
      last = Buffer.concat([last.subarray(0, shared), r.bytes(unshared)]);
      out.push([last, r.bytes(valueLen)]);
    }
    return out;
  };
  for (const [, handle] of entries(block(index))) {
    const h = new Reader(handle);
    for (const [ikey, value] of entries(block({ offset: h.varint(), size: h.varint() }))) {
      const trailer = ikey.readBigUInt64LE(ikey.length - 8);
      put(
        into,
        ikey.subarray(0, -8),
        Number(trailer >> 8n),
        (trailer & 0xffn) === 1n ? value : null,
      );
    }
  }
}

/** Live key → value pairs of a LevelDB folder (keys as Latin-1 strings). Unreadable files are skipped. */
export function readLevelDb(dir: string): Map<string, Buffer> {
  const all = new Map<string, Entry>();
  for (const name of readdirSync(dir)) {
    const read = name.endsWith(".log")
      ? readLog
      : name.endsWith(".ldb") || name.endsWith(".sst")
        ? readTable
        : null;
    if (!read) continue;
    try {
      read(readFileSync(join(dir, name)), all);
    } catch {
      // Damaged or half-written file: the other files still count.
    }
  }
  const live = new Map<string, Buffer>();
  for (const [k, { value }] of all) if (value) live.set(k, value);
  return live;
}
