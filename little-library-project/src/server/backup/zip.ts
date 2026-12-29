/**
 * Minimal ZIP reader/writer for the V6 backup format (no extra dependencies).
 * Uses stored/deflated entries with CRC-32, and strictly validates entry names
 * and sizes before decompressing untrusted backup files.
 */

import { deflateRawSync, inflateRawSync } from 'node:zlib';

export interface ZipEntry {
  name: string;
  data: Buffer;
}

const MAX_ENTRY_BYTES = 60 * 1024 * 1024;
const MAX_TOTAL_BYTES = 120 * 1024 * 1024;
const MAX_ENTRIES = 4000;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function createZip(entries: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const compressed = deflateRawSync(entry.data, { level: 6 });
    const checksum = crc32(entry.data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + compressed.length;
  }

  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, ...centrals, end]);
}

export function readZip(buffer: Buffer): ZipEntry[] {
  if (buffer.length < 22 || buffer.readUInt32LE(buffer.length - 22) !== 0x06054b50) {
    throw new Error('That file is not a valid ZIP archive.');
  }
  const entryCount = buffer.readUInt16LE(buffer.length - 22 + 10);
  const centralSize = buffer.readUInt32LE(buffer.length - 22 + 12);
  const centralOffset = buffer.readUInt32LE(buffer.length - 22 + 16);
  if (entryCount > MAX_ENTRIES || centralOffset + centralSize > buffer.length) {
    throw new Error('That backup archive is too large or damaged.');
  }

  const result: ZipEntry[] = [];
  let cursor = centralOffset;
  let total = 0;

  for (let index = 0; index < entryCount; index++) {
    const headerStart = cursor;
    if (headerStart + 46 > buffer.length || buffer.readUInt32LE(headerStart) !== 0x02014b50) {
      throw new Error('That backup archive has a damaged index.');
    }
    const method = buffer.readUInt16LE(headerStart + 10);
    const checksum = buffer.readUInt32LE(headerStart + 16);
    const compressedSize = buffer.readUInt32LE(headerStart + 20);
    const size = buffer.readUInt32LE(headerStart + 24);
    const nameLength = buffer.readUInt16LE(headerStart + 28);
    const extraLength = buffer.readUInt16LE(headerStart + 30);
    const commentLength = buffer.readUInt16LE(headerStart + 32);
    const localOffset = buffer.readUInt32LE(headerStart + 42);
    const entryName = buffer.subarray(headerStart + 46, headerStart + 46 + nameLength).toString('utf8');
    cursor = headerStart + 46 + nameLength + extraLength + commentLength;
    if (cursor > buffer.length) throw new Error('That backup archive is damaged.');
    if (entryName.startsWith('/') || entryName.includes('\\') || entryName.split('/').includes('..')) {
      throw new Error('That backup archive contains an unsafe file path.');
    }
    if (size > MAX_ENTRY_BYTES || compressedSize > MAX_ENTRY_BYTES || total + size > MAX_TOTAL_BYTES) {
      throw new Error('That backup archive exceeds the maximum supported size.');
    }
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error('That backup archive is damaged.');
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > buffer.length) throw new Error('That backup archive is truncated.');
    const raw = buffer.subarray(dataStart, dataStart + compressedSize);
    let data: Buffer;
    try {
      data = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw) : Buffer.alloc(0);
    } catch {
      throw new Error('A file inside the backup archive could not be decompressed.');
    }
    if (method !== 0 && method !== 8) throw new Error('That backup uses an unsupported compression format.');
    if (data.length !== size || crc32(data) !== checksum) {
      throw new Error('A file inside the backup archive failed its integrity check.');
    }
    total += data.length;
    result.push({ name: entryName, data });
  }
  return result;
}
