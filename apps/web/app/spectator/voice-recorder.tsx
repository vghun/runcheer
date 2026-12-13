'use client';

import { useEffect, useRef, useState } from 'react';

/** Sample rate of the file sent: enough for a voice, and small (20 s ≈ 640 KB). */
const RATE = 16_000;

export interface Recording {
  /** WAV, PCM 16-bit mono: what iPhone and Android play without any conversion (decided 13/12/2026). */
  blob: Blob;
  durationMs: number;
}

/** Float samples at `from` Hz, averaged down to RATE, as a WAV file. */
function toWav(chunks: Float32Array[], from: number): Blob {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const input = new Float32Array(total);
  let at = 0;
  for (const c of chunks) {
    input.set(c, at);
    at += c.length;
  }
  const ratio = from / RATE;
  const count = Math.floor(total / ratio);
  const out = new DataView(new ArrayBuffer(44 + count * 2));
  const write = (o: number, t: string) => [...t].forEach((ch, i) => out.setUint8(o + i, ch.charCodeAt(0)));
  write(0, 'RIFF');
  out.setUint32(4, 36 + count * 2, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true); // PCM
  out.setUint16(22, 1, true); // mono
  out.setUint32(24, RATE, true);
  out.setUint32(28, RATE * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  write(36, 'data');
  out.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(total, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j]!;
    const v = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([out.buffer], { type: 'audio/wav' });
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const secs = (ms: number) => `${Math.floor(ms / 1000)},${Math.floor((ms % 1000) / 100)} giây`;

/**
 * "Ghi âm": records from the microphone in the browser (no upload until the message is sent), up to `maxMs`,
 * then lets the spectator listen before sending. Plain Web Audio, so it works in Safari on iPhone too.
 */
export function VoiceRecorder({ maxMs, value, onChange }: { maxMs: number; value: Recording | null; onChange: (r: Recording | null) => void }) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!value) return setUrl(null);
    const u = URL.createObjectURL(value.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [value]);
  useEffect(() => () => stopRef.current?.(), []);

  async function start() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) return setError('Trình duyệt này không ghi âm được. Hãy thử Safari hoặc Chrome mới.');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch {
      return setError('Chưa được phép dùng micro. Hãy cho phép micro cho trang này rồi thử lại.');
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const source = ctx.createMediaStreamSource(stream);
    // ScriptProcessor is old but works everywhere (Safari included) without a separate worklet file.
    const node = ctx.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    const began = performance.now();
    node.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    source.connect(node);
    node.connect(ctx.destination);
    const tick = window.setInterval(() => {
      const ms = performance.now() - began;
      setElapsed(ms);
      if (ms >= maxMs) stop();
    }, 100);
    let stopped = false;
    function stop() {
      if (stopped) return;
      stopped = true;
      window.clearInterval(tick);
      node.disconnect();
      source.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      const rate = ctx.sampleRate;
      void ctx.close();
      stopRef.current = null;
      setRecording(false);
      const samples = chunks.reduce((n, c) => n + c.length, 0);
      const durationMs = Math.min(maxMs, Math.round((samples / rate) * 1000));
      if (durationMs < 600) return setError('Ghi âm quá ngắn. Bấm "Ghi âm" rồi nói, bấm "Dừng" khi xong.');
      // Never more than the limit, even if the last chunk ran over.
      const keep: Float32Array[] = [];
      let left = Math.floor((maxMs / 1000) * rate);
      for (const c of chunks) {
        if (left <= 0) break;
        keep.push(c.length <= left ? c : c.subarray(0, left));
        left -= c.length;
      }
      onChange({ blob: toWav(keep, rate), durationMs });
    }
    stopRef.current = stop;
    setElapsed(0);
    setRecording(true);
    onChange(null);
  }

  return (
    <div className="sp-voice">
      {recording ? (
        <div className="sp-inline">
          <span className="sp-rec" aria-live="polite">
            <i aria-hidden /> Đang ghi {secs(elapsed)} / {maxMs / 1000} giây
          </span>
          <button type="button" className="sp-btn" onClick={() => stopRef.current?.()}>
            Dừng
          </button>
        </div>
      ) : value && url ? (
        <div className="sp-inline">
          <audio controls src={url} preload="metadata" />
          <button type="button" className="sp-link" onClick={() => void start()}>
            Ghi lại
          </button>
          <button type="button" className="sp-link bad" onClick={() => onChange(null)}>
            Bỏ ghi âm
          </button>
        </div>
      ) : (
        <button type="button" className="sp-btn ghost sp-rec-btn" onClick={() => void start()}>
          <i aria-hidden /> Ghi âm (tối đa {maxMs / 1000} giây)
        </button>
      )}
      {error && <p className="sp-err">{error}</p>}
    </div>
  );
}
