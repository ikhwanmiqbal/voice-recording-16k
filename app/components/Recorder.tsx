'use client';

import { useState, useRef, useEffect } from 'react';

const SAMPLE_RATE = 16000;

// ─── WAV encoder ────────────────────────────────────────────────────────────
function encodeWAV(chunks: Float32Array[], sr: number): Blob {
  const len = chunks.reduce((a, c) => a + c.length, 0);
  const merged = new Float32Array(len);
  let off = 0;
  for (const c of chunks) { merged.set(c, off); off += c.length; }

  // Convert float32 [-1, 1] → int16 [-32768, 32767]
  const pcm = new Int16Array(merged.length);
  for (let i = 0; i < merged.length; i++) {
    const s = Math.max(-1, Math.min(1, merged[i]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
  }

  // WAV header (44 bytes) + PCM data
  const buf = new ArrayBuffer(44 + pcm.byteLength);
  const v = new DataView(buf);
  const ws = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };

  ws(0, 'RIFF'); v.setUint32(4, 36 + pcm.byteLength, true);
  ws(8, 'WAVE'); ws(12, 'fmt ');
  v.setUint32(16, 16, true);       // fmt chunk size
  v.setUint16(20, 1, true);        // PCM format
  v.setUint16(22, 1, true);        // mono (1 channel)
  v.setUint32(24, sr, true);       // sample rate
  v.setUint32(28, sr * 2, true);   // byte rate = sr * channels * (bitDepth/8)
  v.setUint16(32, 2, true);        // block align
  v.setUint16(34, 16, true);       // bits per sample
  ws(36, 'data'); v.setUint32(40, pcm.byteLength, true);
  new Uint8Array(buf, 44).set(new Uint8Array(pcm.buffer));

  return new Blob([buf], { type: 'audio/wav' });
}

function downloadBlob(url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = `recording_16khz_${Date.now()}.wav`;
  document.body.appendChild(a); // must be in DOM to work on all browsers
  a.click();
  document.body.removeChild(a);
}

function fmt(s: number) {
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// ─── Component ───────────────────────────────────────────────────────────────
export default function Recorder() {
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [audioURL, setAudioURL] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Revoke blob URL on unmount to free memory
  useEffect(() => {
    return () => {
      if (audioURL) URL.revokeObjectURL(audioURL);
    };
  }, [audioURL]);

  async function startRecording() {
    setError(null);
    setAudioURL(null);
    chunksRef.current = [];

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      // AudioContext with desired sample rate.
      // On iOS Safari the browser may override this — we read it back below.
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)({
        sampleRate: SAMPLE_RATE,
      });
      audioCtxRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);

      // ScriptProcessorNode lets us grab raw PCM buffers.
      // It's deprecated (the modern API is AudioWorkletNode) but works
      // everywhere without needing a separate worker file.
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (e) => {
        chunksRef.current.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      };

      source.connect(processor);
      processor.connect(ctx.destination);

      setIsRecording(true);
      setSeconds(0);
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch (e: any) {
      setError(e.message);
    }
  }

  function stopRecording() {
    if (timerRef.current) clearInterval(timerRef.current);
    processorRef.current?.disconnect();
    streamRef.current?.getTracks().forEach((t) => t.stop());

    // Read actual sample rate — may differ from SAMPLE_RATE on iOS Safari
    const actualRate = audioCtxRef.current?.sampleRate ?? SAMPLE_RATE;
    audioCtxRef.current?.close();

    const blob = encodeWAV(chunksRef.current, actualRate);
    const url = URL.createObjectURL(blob);
    setAudioURL(url);
    setIsRecording(false);
  }

  return (
    <div style={styles.card}>
      <span style={styles.badge}>16 000 Hz · Mono · WAV</span>
      <h1 style={styles.h1}>Voice Recorder</h1>
      <p style={styles.sub}>Tap the mic to start recording</p>

      <button
        style={{
          ...styles.micBtn,
          ...(isRecording ? styles.micBtnRecording : {}),
        }}
        onClick={isRecording ? stopRecording : startRecording}
        aria-label={isRecording ? 'Stop recording' : 'Start recording'}
      >
        {isRecording ? <IconStop /> : <IconMic />}
      </button>

      <p style={styles.btnLabel}>{isRecording ? 'Tap to stop' : 'Tap to record'}</p>

      <div style={{ ...styles.timer, ...(isRecording ? {} : styles.timerIdle) }}>
        {fmt(seconds)}
      </div>

      {error && <div style={styles.error}>{error}</div>}

      {audioURL && (
        <div style={styles.result}>
          <audio controls src={audioURL} style={{ width: '100%', marginBottom: 12 }} />
          <button style={styles.saveBtn} onClick={() => downloadBlob(audioURL)}>
            <IconDownload />
            Save as WAV
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Icons ───────────────────────────────────────────────────────────────────
function IconMic() {
  return (
    <svg width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="22" />
      <line x1="8" y1="22" x2="16" y2="22" />
    </svg>
  );
}

function IconStop() {
  return (
    <svg width="24" height="24" fill="currentColor" viewBox="0 0 24 24">
      <rect x="4" y="4" width="16" height="16" rx="3" />
    </svg>
  );
}

function IconDownload() {
  return (
    <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" style={{ marginRight: 6 }}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────
const styles: Record<string, React.CSSProperties> = {
  card: {
    width: '100%',
    maxWidth: 380,
    background: '#19191d',
    border: '1px solid #2e2e34',
    borderRadius: 20,
    padding: '2.5rem 2rem',
    textAlign: 'center',
  },
  badge: {
    display: 'inline-block',
    padding: '4px 12px',
    background: '#1a2a1a',
    border: '1px solid #2d4a2d',
    borderRadius: 99,
    fontSize: 12,
    fontFamily: 'monospace',
    color: '#4ade80',
    marginBottom: '1.5rem',
    letterSpacing: '0.05em',
  },
  h1: { fontSize: 22, fontWeight: 600, marginBottom: 6 },
  sub: { fontSize: 13, color: '#777', marginBottom: '2.5rem' },
  micBtn: {
    width: 80,
    height: 80,
    borderRadius: '50%',
    border: '1px solid #3a3a40',
    background: '#111113',
    color: '#f0f0f3',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    margin: '0 auto 1.25rem',
  },
  micBtnRecording: {
    background: '#2a1215',
    borderColor: '#7f2020',
    color: '#f87171',
  },
  btnLabel: { fontSize: 13, color: '#888', marginBottom: '1rem' },
  timer: {
    fontFamily: 'monospace',
    fontSize: 36,
    fontWeight: 500,
    letterSpacing: '0.05em',
    marginBottom: '2rem',
    color: '#f0f0f3',
  },
  timerIdle: { color: '#2e2e34' },
  result: {
    background: '#111113',
    border: '1px solid #2e2e34',
    borderRadius: 12,
    padding: '1rem',
  },
  saveBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    padding: 10,
    fontSize: 13,
    fontWeight: 500,
    background: 'transparent',
    border: '1px solid #3a3a40',
    borderRadius: 10,
    color: '#f0f0f3',
    cursor: 'pointer',
  },
  error: {
    marginTop: '1rem',
    padding: '10px 14px',
    background: '#2a1215',
    border: '1px solid #6b2020',
    borderRadius: 10,
    fontSize: 13,
    color: '#f87171',
  },
};
