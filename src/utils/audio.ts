export interface EncodedWav {
  base64: string;
  seconds: number;
  blob: Blob;
  sizeBytes: number;
}

export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('x-rts', '1');
  if (init.body && !headers.has('Content-Type') && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) {
    let errorMessage = `অনুরোধ ব্যর্থ হয়েছে (${response.status})`;
    try {
      const json = (await response.json()) as { error?: string; detail?: string };
      errorMessage = json.error || json.detail || errorMessage;
    } catch {
      // keep default Bengali error
    }
    throw new Error(errorMessage);
  }
  return response;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Decodes any browser-supported audio Blob/File and resamples it to
 * mono 24 kHz 16-bit RIFF WAV (matching Gemini speech models).
 */
export async function blobToWav24k(blob: Blob): Promise<EncodedWav> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const decodeCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    const raw = await blob.arrayBuffer();
    decoded = await decodeCtx.decodeAudioData(raw.slice(0));
  } finally {
    await decodeCtx.close().catch(() => {});
  }

  const targetRate = 24000;
  const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
  const offline = new OfflineAudioContext(1, frameCount, targetRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();

  const rendered = await offline.startRendering();
  const samples = rendered.getChannelData(0);
  const wavBuffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(wavBuffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, samples.length * 2, true);

  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }

  return {
    base64: arrayBufferToBase64(wavBuffer),
    seconds: decoded.duration,
    blob: new Blob([wavBuffer], { type: 'audio/wav' }),
    sizeBytes: wavBuffer.byteLength,
  };
}

export async function getAudioBlobDuration(blob: Blob): Promise<number> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0));
    return decoded.duration;
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function extractWaveformPeaks(url: string, barCount = 56): Promise<number[]> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const resp = await fetch(url);
    const buffer = await resp.arrayBuffer();
    const audio = await ctx.decodeAudioData(buffer);
    const channel = audio.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(channel.length / barCount));
    const peaks: number[] = [];
    let maxPeak = 0.001;
    for (let i = 0; i < barCount; i += 1) {
      let sum = 0;
      const start = i * blockSize;
      const end = Math.min(channel.length, start + blockSize);
      for (let j = start; j < end; j += 1) {
        const amp = Math.abs(channel[j]);
        if (amp > sum) sum = amp;
      }
      if (sum > maxPeak) maxPeak = sum;
      peaks.push(sum);
    }
    return peaks.map((p) => Math.max(0.1, Math.min(1, p / maxPeak)));
  } catch {
    return Array.from({ length: barCount }, () => 0.25);
  } finally {
    await ctx.close().catch(() => {});
  }
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatBnDigits(value: string | number): string {
  const map: Record<string, string> = {
    '0': '০',
    '1': '১',
    '2': '২',
    '3': '৩',
    '4': '৪',
    '5': '৫',
    '6': '৬',
    '7': '৭',
    '8': '৮',
    '9': '৯',
  };
  return String(value).replace(/\d/g, (d) => map[d] || d);
}

export function getBestRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}
