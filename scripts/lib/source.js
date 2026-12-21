import { gunzipSync, inflateRawSync } from 'node:zlib';

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

export function unzipDictionary(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a valid ZIP archive (end of central directory not found).');
  const count = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || pos === 0xffffffff) throw new Error('ZIP64 archives are not supported.');

  const entries = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(pos) !== CEN_SIG) throw new Error('Corrupt ZIP central directory.');
    const nameLen = buf.readUInt16LE(pos + 28);
    entries.push({
      method: buf.readUInt16LE(pos + 10),
      compressedSize: buf.readUInt32LE(pos + 20),
      size: buf.readUInt32LE(pos + 24),
      localOffset: buf.readUInt32LE(pos + 42),
      name: buf.toString('utf8', pos + 46, pos + 46 + nameLen),
    });
    pos += 46 + nameLen + buf.readUInt16LE(pos + 30) + buf.readUInt16LE(pos + 32);
  }
  const files = entries.filter((e) => !e.name.endsWith('/'));
  const entry = files.find((e) => /\.(u8|txt)$/i.test(e.name)) || files[0];
  if (!entry) throw new Error('The ZIP archive contains no files.');

  const lo = entry.localOffset;
  if (buf.readUInt32LE(lo) !== LOC_SIG) throw new Error('Corrupt ZIP local header.');
  const start = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
  const raw = buf.subarray(start, start + entry.compressedSize);
  let data;
  if (entry.method === 0) data = raw;
  else if (entry.method === 8) data = inflateRawSync(raw);
  else throw new Error(`Unsupported ZIP compression method ${entry.method}.`);
  if (data.length !== entry.size) throw new Error(`ZIP entry "${entry.name}" is truncated (expected ${entry.size} bytes, got ${data.length}).`);
  return data;
}

export function decodeSource(buf) {
  if (buf[0] === 0x50 && buf[1] === 0x4b) buf = unzipDictionary(buf);
  else if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
  return buf.toString('utf8').replace(/^\uFEFF/, '');
}
