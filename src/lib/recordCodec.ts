export type DecodedRecord = {
  timestampNs: bigint;
  sampleRateHz: number;
  nSamples: number;
  channelId: number;
  sourceId: number;
  samples: Float32Array;
};

export type WSFrame = {
  offset: bigint;
  brokerTimestampNs: bigint;
  record: DecodedRecord;
};

export function decodeRecordView(
  view: DataView,
  byteOffset = 0,
  byteLength = view.byteLength - byteOffset,
): DecodedRecord {
  if (byteOffset < 0 || byteLength < 0 || byteOffset + byteLength > view.byteLength) {
    throw new Error(
      `invalid view range: offset=${byteOffset}, length=${byteLength}, buffer=${view.byteLength}`,
    );
  }
  if (byteLength < 20) {
    throw new Error(`frame too short: ${byteLength} bytes`);
  }

  const timestampNs = view.getBigInt64(byteOffset, false);
  const sampleRateHz = view.getInt32(byteOffset + 8, false);
  const nSamples = view.getInt32(byteOffset + 12, false);
  const channelId = view.getInt8(byteOffset + 16);
  const sourceId = view.getInt8(byteOffset + 17);

  if (nSamples < 0) {
    throw new Error(`invalid nSamples: ${nSamples}`);
  }
  const expected = 20 + nSamples * 4;
  if (byteLength !== expected) {
    throw new Error(`length mismatch: got ${byteLength}, expected ${expected}`);
  }

  // Float32Array напрямую не подходит — буфер big-endian, читаем по одному
  const samples = new Float32Array(nSamples);
  const samplesBase = byteOffset + 20;
  for (let i = 0; i < nSamples; i++) {
    samples[i] = view.getFloat32(samplesBase + i * 4, false);
  }

  return { timestampNs, sampleRateHz, nSamples, channelId, sourceId, samples };
}

export function decodeWSFrame(buffer: ArrayBuffer): WSFrame {
  if (buffer.byteLength < 16 + 20) {
    throw new Error(`ws frame too short: ${buffer.byteLength} bytes`);
  }
  const view = new DataView(buffer);
  const offset = view.getBigInt64(0, false);
  const brokerTimestampNs = view.getBigInt64(8, false);
  const record = decodeRecordView(view, 16, buffer.byteLength - 16);
  return { offset, brokerTimestampNs, record };
}

export function decodeRecord(raw: string): DecodedRecord {
  const b64 = raw.startsWith('base64:') ? raw.slice(7) : raw;
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const u8 = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return decodeRecordView(new DataView(buf), 0, buf.byteLength);
}
