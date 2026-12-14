/**
 * A small FIT decoder: only what a run needs (file_id, record, session). FIT is Garmin's binary format
 * (https://developer.garmin.com/fit/protocol/). Pure: bytes in, plain data out.
 */

const FIT_EPOCH_MS = Date.UTC(1989, 11, 31);
const SEMICIRCLE = 180 / 2 ** 31;

const MSG_FILE_ID = 0;
const MSG_SESSION = 18;
const MSG_RECORD = 20;
/** file_id.type values. */
export const FIT_FILE_ACTIVITY = 4;
export const FIT_FILE_COURSE = 6;
/** file_id.manufacturer values. */
const MANUFACTURER_GARMIN = 1;
const MANUFACTURER_STRAVA = 265;

interface FieldDef {
  num: number;
  size: number;
  baseType: number;
}
interface MsgDef {
  global: number;
  littleEndian: boolean;
  fields: FieldDef[];
  /** Bytes of the data message, developer fields included (skipped). */
  length: number;
}

export interface FitRecord {
  time: number;
  lat?: number;
  lon?: number;
  distanceMeters?: number;
  ele?: number;
  heartRate?: number;
  cadence?: number;
}

export interface FitData {
  fileType?: number;
  manufacturer?: 'GARMIN' | 'STRAVA' | 'OTHER';
  records: FitRecord[];
  session?: { startedAt?: number; timerSeconds?: number; distanceMeters?: number };
}

export function isFit(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && bytes[8] === 0x2e && bytes[9] === 0x46 && bytes[10] === 0x49 && bytes[11] === 0x54; // ".FIT"
}

/** Reads one field value; undefined for FIT's "invalid" markers and for arrays/strings, which are not needed here. */
function readValue(view: DataView, at: number, f: FieldDef, le: boolean): number | undefined {
  switch (f.baseType & 0x1f) {
    case 0x00: // enum
    case 0x02: // uint8
    case 0x0a: // uint8z
    case 0x0d: {
      if (f.size !== 1) return undefined;
      const v = view.getUint8(at);
      return v === 0xff || ((f.baseType & 0x1f) === 0x0a && v === 0) ? undefined : v;
    }
    case 0x01: {
      if (f.size !== 1) return undefined;
      const v = view.getInt8(at);
      return v === 0x7f ? undefined : v;
    }
    case 0x03: {
      if (f.size !== 2) return undefined;
      const v = view.getInt16(at, le);
      return v === 0x7fff ? undefined : v;
    }
    case 0x04:
    case 0x0b: {
      if (f.size !== 2) return undefined;
      const v = view.getUint16(at, le);
      return v === 0xffff || ((f.baseType & 0x1f) === 0x0b && v === 0) ? undefined : v;
    }
    case 0x05: {
      if (f.size !== 4) return undefined;
      const v = view.getInt32(at, le);
      return v === 0x7fffffff ? undefined : v;
    }
    case 0x06:
    case 0x0c: {
      if (f.size !== 4) return undefined;
      const v = view.getUint32(at, le);
      return v === 0xffffffff || ((f.baseType & 0x1f) === 0x0c && v === 0) ? undefined : v;
    }
    case 0x08: {
      if (f.size !== 4) return undefined;
      const v = view.getFloat32(at, le);
      return Number.isFinite(v) ? v : undefined;
    }
    case 0x09: {
      if (f.size !== 8) return undefined;
      const v = view.getFloat64(at, le);
      return Number.isFinite(v) ? v : undefined;
    }
    default:
      return undefined;
  }
}

const fitTime = (seconds: number) => FIT_EPOCH_MS + seconds * 1000;

/** Throws on a file that is not FIT or is cut short. */
export function decodeFit(bytes: Uint8Array): FitData {
  if (!isFit(bytes)) throw new Error('Không phải file FIT.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = bytes[0]!;
  const dataSize = view.getUint32(4, true);
  const end = Math.min(bytes.length, headerSize + dataSize);
  const defs = new Map<number, MsgDef>();
  const out: FitData = { records: [] };
  let p = headerSize;
  let lastTimestamp = 0;

  while (p < end) {
    const header = bytes[p++]!;
    if (header & 0x80) {
      // Compressed timestamp header: a 5-bit offset from the last full timestamp.
      const local = (header >> 5) & 0x03;
      const offset = header & 0x1f;
      let ts = (lastTimestamp & ~0x1f) + offset;
      if (offset < (lastTimestamp & 0x1f)) ts += 0x20;
      lastTimestamp = ts;
      const def = defs.get(local);
      if (!def) throw new Error('File FIT hỏng.');
      handle(def, p, ts);
      p += def.length;
      continue;
    }
    const local = header & 0x0f;
    if (header & 0x40) {
      const hasDev = (header & 0x20) !== 0;
      if (p + 5 > end) throw new Error('File FIT bị cắt ngắn.');
      const littleEndian = bytes[p + 1] === 0;
      const global = littleEndian ? view.getUint16(p + 2, true) : view.getUint16(p + 2, false);
      const count = bytes[p + 4]!;
      p += 5;
      const fields: FieldDef[] = [];
      let length = 0;
      for (let i = 0; i < count; i++) {
        fields.push({ num: bytes[p]!, size: bytes[p + 1]!, baseType: bytes[p + 2]! });
        length += bytes[p + 1]!;
        p += 3;
      }
      if (hasDev) {
        const devCount = bytes[p++]!;
        for (let i = 0; i < devCount; i++) {
          length += bytes[p + 1]!;
          p += 3;
        }
      }
      defs.set(local, { global, littleEndian, fields, length });
      continue;
    }
    const def = defs.get(local);
    if (!def) throw new Error('File FIT hỏng.');
    if (p + def.length > end) throw new Error('File FIT bị cắt ngắn.');
    handle(def, p, undefined);
    p += def.length;
  }
  return out;

  function handle(def: MsgDef, at: number, compressedTs: number | undefined) {
    if (def.global !== MSG_FILE_ID && def.global !== MSG_RECORD && def.global !== MSG_SESSION) {
      // Keep the running timestamp current for compressed headers.
      let off = at;
      for (const f of def.fields) {
        if (f.num === 253) {
          const v = readValue(view, off, f, def.littleEndian);
          if (v !== undefined) lastTimestamp = v;
        }
        off += f.size;
      }
      return;
    }
    const v = new Map<number, number>();
    let off = at;
    for (const f of def.fields) {
      const value = readValue(view, off, f, def.littleEndian);
      if (value !== undefined) v.set(f.num, value);
      off += f.size;
    }
    if (v.has(253)) lastTimestamp = v.get(253)!;
    if (def.global === MSG_FILE_ID) {
      out.fileType = v.get(0);
      const m = v.get(1);
      out.manufacturer = m === MANUFACTURER_GARMIN ? 'GARMIN' : m === MANUFACTURER_STRAVA ? 'STRAVA' : 'OTHER';
    } else if (def.global === MSG_RECORD) {
      const ts = v.get(253) ?? compressedTs;
      if (ts === undefined) return;
      const r: FitRecord = { time: fitTime(ts) };
      const lat = v.get(0);
      const lon = v.get(1);
      if (lat !== undefined && lon !== undefined) {
        r.lat = lat * SEMICIRCLE;
        r.lon = lon * SEMICIRCLE;
      }
      if (v.has(5)) r.distanceMeters = v.get(5)! / 100;
      const alt = v.get(78) ?? v.get(2);
      if (alt !== undefined) r.ele = alt / 5 - 500;
      if (v.has(3)) r.heartRate = v.get(3);
      // Running cadence is stored per foot (strides per minute): steps = twice that.
      if (v.has(4)) r.cadence = v.get(4)! * 2;
      out.records.push(r);
    } else {
      const s: NonNullable<FitData['session']> = {};
      if (v.has(2)) s.startedAt = fitTime(v.get(2)!);
      if (v.has(8)) s.timerSeconds = v.get(8)! / 1000;
      if (v.has(9)) s.distanceMeters = v.get(9)! / 100;
      out.session = s;
    }
  }
}
