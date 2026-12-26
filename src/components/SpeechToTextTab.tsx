import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  FileAudio,
  Loader2,
  Mic,
  Square,
  Upload,
} from 'lucide-react';
import {
  apiFetch,
  blobToWav24k,
  formatFileSize,
  formatTime,
  getBestRecorderMimeType,
} from '../utils/audio';

interface SpeechToTextTabProps {
  onSendToVoiceOver: (transcript: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const MAX_STT_SECONDS = 300;

export function SpeechToTextTab({ onSendToVoiceOver, onNotify }: SpeechToTextTabProps) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [audioSourceLabel, setAudioSourceLabel] = useState<string>('');
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [copied, setCopied] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (analyserRafRef.current) cancelAnimationFrame(analyserRafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => {});
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    };
  }, [audioPreviewUrl]);

  const setNewAudio = (blob: Blob, label: string) => {
    if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    setAudioBlob(blob);
    setAudioPreviewUrl(URL.createObjectURL(blob));
    setAudioSourceLabel(label);
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (analyserRafRef.current) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setLevel(0);
    setRecording(false);
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const updateMeter = () => {
        analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i += 1) sum += dataArray[i];
        const avg = sum / dataArray.length;
        setLevel(Math.min(1, avg / 90));
        analyserRafRef.current = requestAnimationFrame(updateMeter);
      };
      updateMeter();

      const mimeType = getBestRecorderMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const recorded = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (fileInputRef.current) fileInputRef.current.value = '';
        setNewAudio(recorded, `মাইক্রোফোন রেকর্ডিং (${formatFileSize(recorded.size)})`);
        onNotify('রেকর্ডিং সম্পন্ন হয়েছে। এখন লেখায় রূপান্তর করুন।');
      };

      setElapsed(0);
      setRecording(true);
      recorder.start();
      onNotify('মাইক্রোফোন চালু হয়েছে — কথা বলুন…');

      const startedAt = Date.now();
      timerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - startedAt) / 1000);
        setElapsed(secs);
        if (secs >= MAX_STT_SECONDS) {
          stopRecording();
        }
      }, 250);
    } catch {
      onNotify('মাইক্রোফোনের অনুমতি দিন অথবা অডিও ফাইল আপলোড করুন।', true);
    }
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('audio/')) {
      onNotify('অনুগ্রহ করে একটি বৈধ অডিও ফাইল নির্বাচন করুন।', true);
      return;
    }
    setNewAudio(file, `${file.name} (${formatFileSize(file.size)})`);
    onNotify('অডিও ফাইল নির্বাচন করা হয়েছে।');
  };

  const handleTranscribe = async () => {
    if (!audioBlob) {
      onNotify('আগে মাইকে বলুন অথবা অডিও ফাইল নির্বাচন করুন।', true);
      return;
    }
    setTranscribing(true);
    onNotify('অডিও প্রস্তুত ও রূপান্তর হচ্ছে…');
    try {
      const wav = await blobToWav24k(audioBlob);
      if (wav.seconds > MAX_STT_SECONDS) {
        onNotify('একবারে সর্বোচ্চ ৫ মিনিটের অডিও রূপান্তর করা যাবে।', true);
        setTranscribing(false);
        return;
      }
      const resp = await apiFetch('/api/transcribe', {
        method: 'POST',
        body: JSON.stringify({ audio: wav.base64, mimeType: 'audio/wav' }),
      });
      const json = (await resp.json()) as { text: string };
      setTranscript(json.text);
      onNotify('ভয়েস সফলভাবে লেখায় রূপান্তর হয়েছে।');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'লেখায় রূপান্তর করা যায়নি।', true);
    } finally {
      setTranscribing(false);
    }
  };

  const handleCopy = async () => {
    if (!transcript.trim()) return;
    await navigator.clipboard.writeText(transcript).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
    onNotify('লেখা কপি হয়েছে।');
  };

  return (
    <section className="rounded-xl border border-[var(--rts-line)] bg-[var(--rts-card)] p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold tracking-tight text-[var(--rts-ink)] sm:text-2xl">
          ভয়েস থেকে লেখা
        </h2>
        <span className="text-xs text-[var(--rts-mute)]">
          বাংলা, আরবি, উর্দু, ইংরেজি · একবারে সর্বোচ্চ ৫ মিনিট
        </span>
      </div>

      {/* Microphone capture */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          {!recording ? (
            <button
              type="button"
              onClick={startRecording}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-4 py-2.5 text-base font-medium text-[var(--rts-ink)] transition-colors hover:bg-[var(--rts-subtle)]"
            >
              <Mic className="h-5 w-5 text-[var(--rts-accent)]" />
              <span>{audioBlob ? 'আবার রেকর্ড করুন' : 'বলা শুরু'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-red-500 bg-red-600 px-4 py-2.5 text-base font-semibold text-white transition-colors hover:bg-red-700"
            >
              <Square className="h-4 w-4 fill-current" />
              <span>থামান</span>
            </button>
          )}

          {recording && (
            <div className="flex min-w-[200px] flex-1 items-center gap-3">
              <span className="font-mono-nums text-sm font-semibold text-red-600 dark:text-red-400">
                {formatTime(elapsed)}
              </span>
              <div
                className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--rts-subtle)]"
                aria-label="মাইক্রোফোনের ভলিউম লেভেল"
              >
                <div
                  className="h-full rounded-full bg-[var(--rts-accent)] transition-transform duration-75"
                  style={{
                    transformOrigin: 'left center',
                    transform: `scaleX(${Math.max(0.03, level)})`,
                  }}
                />
              </div>
              <span className="font-mono-nums text-xs text-[var(--rts-mute)]">05:00</span>
            </div>
          )}
        </div>

        {/* File upload zone */}
        <div>
          <label className="mb-1.5 block text-sm font-medium text-[var(--rts-mute)]">
            অথবা অডিও ফাইল
          </label>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFile(e.dataTransfer.files?.[0]);
            }}
            className={`flex flex-col gap-3 rounded-lg border border-dashed p-4 transition-colors sm:flex-row sm:items-center sm:justify-between ${
              dragging
                ? 'border-[var(--rts-accent)] bg-[var(--rts-subtle)]'
                : 'border-[var(--rts-line)] bg-[var(--rts-bg)]'
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <FileAudio className="h-5 w-5 shrink-0 text-[var(--rts-mute)]" />
              <span className="truncate text-sm text-[var(--rts-ink)]">
                {audioSourceLabel || 'WAV, MP3, M4A, WebM বা OGG ফাইল এখানে ছাড়ুন অথবা বেছে নিন'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-3.5 py-2 text-sm font-medium text-[var(--rts-ink)] hover:bg-[var(--rts-subtle)]"
            >
              <Upload className="h-4 w-4" />
              <span>ফাইল বেছে নিন</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              onChange={(e) => handleFile(e.target.files?.[0])}
              className="hidden"
              aria-label="অডিও ফাইল নির্বাচন করুন"
            />
          </div>
        </div>

        {/* Recorded / uploaded audio preview */}
        {audioPreviewUrl && (
          <div className="rounded-lg border border-[var(--rts-line)] bg-[var(--rts-subtle)] p-3">
            <audio src={audioPreviewUrl} controls className="w-full" />
          </div>
        )}

        {/* Primary CTA */}
        <div className="pt-1">
          <button
            type="button"
            onClick={handleTranscribe}
            disabled={transcribing || recording || !audioBlob}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg bg-[var(--rts-accent)] px-6 py-2.5 text-base font-bold text-[var(--rts-on-accent)] transition-colors hover:bg-[var(--rts-accent-hover)] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {transcribing ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <FileAudio className="h-5 w-5" />
            )}
            <span>{transcribing ? 'রূপান্তর হচ্ছে…' : 'লেখায় রূপান্তর'}</span>
          </button>
        </div>
      </div>

      {/* Transcript output */}
      {transcript && (
        <div className="mt-6 border-t border-[var(--rts-line)] pt-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[var(--rts-ink)]">রূপান্তরিত লেখা</h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-3 py-1.5 text-sm font-medium text-[var(--rts-ink)] hover:bg-[var(--rts-subtle)]"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? 'কপি হয়েছে' : 'কপি'}</span>
              </button>
              <button
                type="button"
                onClick={() => onSendToVoiceOver(transcript)}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--rts-gold)] px-3.5 py-1.5 text-sm font-bold text-[#14213d] transition-colors hover:bg-[var(--rts-gold-hover)]"
              >
                <span>ভয়েস ওভারের বাক্সে নিন</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
          <textarea
            rows={6}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            dir="auto"
            aria-label="রূপান্তরিত লেখা"
            className="w-full resize-y rounded-lg border border-[var(--rts-line)] bg-[var(--rts-bg)] p-4 text-base text-[var(--rts-ink)]"
          />
        </div>
      )}
    </section>
  );
}
