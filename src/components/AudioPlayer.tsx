import { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw } from 'lucide-react';
import { extractWaveformPeaks, formatTime } from '../utils/audio';

interface AudioPlayerProps {
  src: string;
  playbackRate: number;
  downloadName?: string;
  label?: string;
  compact?: boolean;
  onDuration?: (seconds: number) => void;
}

export function AudioPlayer({
  src,
  playbackRate,
  downloadName = 'rts-voice.wav',
  label,
  compact = false,
  onDuration,
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [peaks, setPeaks] = useState<number[]>([]);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    let cancelled = false;
    extractWaveformPeaks(src, compact ? 42 : 68).then((result) => {
      if (!cancelled) setPeaks(result);
    });
    return () => {
      cancelled = true;
    };
  }, [src, compact]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, src]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || peaks.length === 0) return;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth || 300;
      const height = canvas.clientHeight || (compact ? 36 : 48);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const isDark = document.documentElement.classList.contains('dark');
      const playedColor = isDark ? '#8db7f5' : '#1f4e8c';
      const unplayedColor = isDark ? '#2a3b59' : '#cfd7e4';
      const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

      const barGap = 3;
      const barWidth = Math.max(2, (width - barGap * (peaks.length - 1)) / peaks.length);
      const midY = height / 2;

      peaks.forEach((amp, i) => {
        const x = i * (barWidth + barGap);
        const h = Math.max(4, amp * (height - 8));
        const y = midY - h / 2;
        const barProgress = (i + 0.5) / peaks.length;
        ctx.fillStyle = barProgress <= progress ? playedColor : unplayedColor;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, h, 2);
        ctx.fill();
      });
    };

    draw();
    const observer = new MutationObserver(draw);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [peaks, currentTime, duration, compact]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.playbackRate = playbackRate;
      await el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const restart = () => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = 0;
    setCurrentTime(0);
    el.playbackRate = playbackRate;
    el.play().catch(() => {});
  };

  const handleSeek = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const el = audioRef.current;
    const canvas = canvasRef.current;
    if (!el || !canvas || duration <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * duration;
    setCurrentTime(el.currentTime);
  };

  return (
    <div
      className={`rounded-xl border border-[var(--rts-line)] bg-[var(--rts-subtle)] ${
        compact ? 'p-3' : 'p-4'
      }`}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          e.currentTarget.playbackRate = playbackRate;
          if (Number.isFinite(d)) {
            setDuration(d);
            onDuration?.(d);
          }
        }}
      />

      {label && (
        <div className="mb-2.5 flex items-center justify-between gap-2 text-xs text-[var(--rts-mute)]">
          <span className="truncate font-medium text-[var(--rts-ink)]">{label}</span>
          <span className="font-mono-nums shrink-0">{playbackRate.toFixed(1)}× গতি</span>
        </div>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? 'বিরতি দিন' : 'শুনুন'}
          className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--rts-accent)] text-[var(--rts-on-accent)] transition-colors hover:bg-[var(--rts-accent-hover)]"
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
        </button>

        <div className="min-w-0 flex-1">
          <canvas
            ref={canvasRef}
            onClick={handleSeek}
            className={`block w-full cursor-pointer ${compact ? 'h-9' : 'h-12'}`}
            aria-label="অডিও ওয়েভফর্ম ও সিক বার"
          />
          <div className="mt-1 flex items-center justify-between text-xs text-[var(--rts-mute)] font-mono-nums">
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!compact && (
            <button
              type="button"
              onClick={restart}
              title="শুরু থেকে শুনুন"
              aria-label="শুরু থেকে শুনুন"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] text-[var(--rts-ink)] transition-colors hover:bg-[var(--rts-subtle)]"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
          <a
            href={src}
            download={downloadName}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-3 text-sm font-medium text-[var(--rts-ink)] transition-colors hover:bg-[var(--rts-subtle)]"
          >
            <Download className="h-4 w-4" />
            <span className={compact ? 'sr-only sm:not-sr-only' : ''}>WAV ডাউনলোড</span>
          </a>
        </div>
      </div>
    </div>
  );
}
