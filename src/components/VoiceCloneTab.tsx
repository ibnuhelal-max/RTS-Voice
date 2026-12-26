import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Mic,
  Square,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import {
  CONSENT_PHRASES,
  type ConsentLangId,
  type CustomVoice,
} from '../types/voice';
import {
  apiFetch,
  blobToWav24k,
  formatBnDigits,
  formatFileSize,
  formatTime,
  getAudioBlobDuration,
  getBestRecorderMimeType,
} from '../utils/audio';

interface VoiceCloneTabProps {
  customVoices: CustomVoice[];
  onCreated: (voice: CustomVoice) => void;
  onUseVoice: (voiceId: string) => void;
  onDeleteVoice: (voiceId: string) => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

interface TakeState {
  blob: Blob | null;
  url: string | null;
  label: string;
  duration: number | null;
}

export function VoiceCloneTab({
  customVoices,
  onCreated,
  onUseVoice,
  onDeleteVoice,
  onNotify,
}: VoiceCloneTabProps) {
  const [name, setName] = useState('');
  const [consentLang, setConsentLang] = useState<ConsentLangId>('bn');
  const [adultConfirmed, setAdultConfirmed] = useState(false);

  const [sample, setSample] = useState<TakeState>({
    blob: null,
    url: null,
    label: '',
    duration: null,
  });
  const [consent, setConsent] = useState<TakeState>({
    blob: null,
    url: null,
    label: '',
    duration: null,
  });

  const [activeRec, setActiveRec] = useState<'sample' | 'consent' | null>(null);
  const [recSeconds, setRecSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitStep, setSubmitStep] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const sampleFileRef = useRef<HTMLInputElement | null>(null);
  const consentFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (sample.url) URL.revokeObjectURL(sample.url);
      if (consent.url) URL.revokeObjectURL(consent.url);
    };
  }, [sample.url, consent.url]);

  const stopRec = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setActiveRec(null);
  };

  const assignTake = async (target: 'sample' | 'consent', blob: Blob, label: string) => {
    const url = URL.createObjectURL(blob);
    let dur: number | null = null;
    try {
      dur = await getAudioBlobDuration(blob);
    } catch {
      dur = null;
    }
    const setter = target === 'sample' ? setSample : setConsent;
    setter((prev) => {
      if (prev.url) URL.revokeObjectURL(prev.url);
      return { blob, url, label, duration: dur };
    });
  };

  const startRec = async (target: 'sample' | 'consent') => {
    if (activeRec === target) {
      stopRec();
      return;
    }
    if (activeRec) stopRec();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const mimeType = getBestRecorderMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const recorded = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (target === 'sample' && sampleFileRef.current) sampleFileRef.current.value = '';
        if (target === 'consent' && consentFileRef.current) consentFileRef.current.value = '';
        assignTake(target, recorded, `রেকর্ডকৃত অডিও (${formatFileSize(recorded.size)})`);
      };

      setRecSeconds(0);
      setActiveRec(target);
      recorder.start();

      const startAt = Date.now();
      timerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - startAt) / 1000);
        setRecSeconds(secs);
        if (target === 'sample' && secs >= 30) {
          stopRec();
        } else if (target === 'consent' && secs >= 40) {
          stopRec();
        }
      }, 250);
    } catch {
      onNotify('মাইক্রোফোনের অনুমতি দিন অথবা অডিও ফাইল আপলোড করুন।', true);
    }
  };

  const handleFile = (target: 'sample' | 'consent', file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('audio/')) {
      onNotify('অনুগ্রহ করে একটি বৈধ অডিও ফাইল নির্বাচন করুন।', true);
      return;
    }
    assignTake(target, file, `${file.name} (${formatFileSize(file.size)})`);
  };

  const handleSubmit = async () => {
    if (!adultConfirmed) {
      onNotify('আগে ঘোষণার ঘরে টিক দিন।', true);
      return;
    }
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      onNotify('অনুগ্রহ করে কণ্ঠের একটি নাম লিখুন।', true);
      return;
    }
    if (!sample.blob || !consent.blob) {
      onNotify('নমুনা এবং সম্মতির উভয় অডিও প্রদান করুন।', true);
      return;
    }

    setSubmitting(true);
    setSubmitStep('অডিও WAV ফরম্যাটে প্রস্তুত হচ্ছে…');
    onNotify('অপেক্ষা করুন…');

    try {
      const sourceWav = await blobToWav24k(sample.blob);
      if (sourceWav.seconds < 9.5 || sourceWav.seconds > 31.5) {
        onNotify(
          `নমুনা অডিও ১০–৩০ সেকেন্ডের হতে হবে (আপনার অডিও: ${sourceWav.seconds.toFixed(1)} সেকেন্ড)।`,
          true
        );
        return;
      }

      setSubmitStep('সম্মতি যাচাই ও কণ্ঠের বৈশিষ্ট্য বিশ্লেষণ হচ্ছে…');
      const consentWav = await blobToWav24k(consent.blob);

      const resp = await apiFetch('/api/clone', {
        method: 'POST',
        body: JSON.stringify({
          name: cleanName,
          consentLang,
          adultConfirmed,
          source: sourceWav.base64,
          consent: consentWav.base64,
        }),
      });

      const created = (await resp.json()) as CustomVoice;
      onCreated(created);
      setName('');
      setAdultConfirmed(false);
      setSample({ blob: null, url: null, label: '', duration: null });
      setConsent({ blob: null, url: null, label: '', duration: null });
      if (sampleFileRef.current) sampleFileRef.current.value = '';
      if (consentFileRef.current) consentFileRef.current.value = '';
      onNotify(`'${created.name}' কণ্ঠ তৈরি হয়েছে (★ চিহ্নিত)।`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'কণ্ঠ ক্লোন করা যায়নি।', true);
    } finally {
      setSubmitting(false);
      setSubmitStep('');
    }
  };

  const sampleWindowOk =
    sample.duration !== null && sample.duration >= 9.5 && sample.duration <= 31.5;

  const phrase = CONSENT_PHRASES[consentLang];

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[var(--rts-line)] bg-[var(--rts-card)] p-5 sm:p-6">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-bold tracking-tight text-[var(--rts-ink)] sm:text-2xl">
            নিজের কণ্ঠ ক্লোন করুন
          </h2>
          <span className="text-xs text-[var(--rts-mute)]">নমুনা ১০–৩০ সেকেন্ড · সম্মতি যাচাই</span>
        </div>

        <p className="mb-5 text-sm text-[var(--rts-mute)]">
          আপনার কণ্ঠের নমুনা ও মৌখিক সম্মতি যাচাই করে একটি স্বতন্ত্র ভয়েস ডিজাইন প্রোফাইল (★) তৈরি করা হবে, যা ভয়েস ওভার তৈরিতে ব্যবহার করতে পারবেন।
        </p>

        {/* Voice name */}
        <div className="mb-6">
          <label htmlFor="rts-clone-name" className="mb-1.5 block text-sm font-medium text-[var(--rts-mute)]">
            কণ্ঠের নাম
          </label>
          <input
            id="rts-clone-name"
            type="text"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="কণ্ঠের নাম"
            className="w-full rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-3.5 py-2.5 text-base text-[var(--rts-ink)] placeholder:text-[var(--rts-mute)]"
          />
        </div>

        {/* Step 1: Sample Audio */}
        <div className="space-y-3 border-t border-[var(--rts-line)] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-base text-[var(--rts-ink)]">
              <span className="font-bold">১. নমুনা:</span> শান্ত ঘরে ১০–৩০ সেকেন্ড স্বাভাবিকভাবে বলুন
            </p>
            {activeRec === 'sample' && (
              <span className="font-mono-nums text-sm font-semibold text-red-600 dark:text-red-400">
                {formatTime(recSeconds)} / 00:30
              </span>
            )}
          </div>

          {activeRec === 'sample' && (
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--rts-subtle)]">
              <div
                className="h-full rounded-full transition-transform duration-200"
                style={{
                  backgroundColor: recSeconds >= 10 ? '#16a34a' : 'var(--rts-gold)',
                  transformOrigin: 'left center',
                  transform: `scaleX(${Math.min(1, recSeconds / 30)})`,
                }}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => startRec('sample')}
              className={`inline-flex min-h-[42px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                activeRec === 'sample'
                  ? 'border-red-500 bg-red-600 text-white hover:bg-red-700'
                  : 'border-[var(--rts-line)] bg-[var(--rts-card)] text-[var(--rts-ink)] hover:bg-[var(--rts-subtle)]'
              }`}
            >
              {activeRec === 'sample' ? (
                <>
                  <Square className="h-4 w-4 fill-current" />
                  <span>থামান</span>
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4 text-[var(--rts-accent)]" />
                  <span>{sample.blob ? 'আবার রেকর্ড' : 'রেকর্ড'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => sampleFileRef.current?.click()}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-[var(--rts-line)] bg-[var(--rts-bg)] px-4 py-2 text-sm font-medium text-[var(--rts-ink)] hover:bg-[var(--rts-subtle)]"
            >
              <Upload className="h-4 w-4" />
              <span>ফাইল নির্বাচন</span>
            </button>
            <input
              ref={sampleFileRef}
              type="file"
              accept="audio/*"
              onChange={(e) => handleFile('sample', e.target.files?.[0])}
              className="hidden"
              aria-label="নমুনা ফাইল"
            />

            {sample.label && (
              <span
                className={`text-xs ${
                  sample.duration !== null && !sampleWindowOk
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-[var(--rts-mute)]'
                }`}
              >
                {sample.label}
                {sample.duration !== null
                  ? ` · ${formatBnDigits(sample.duration.toFixed(1))} সেকেন্ড${
                      sampleWindowOk ? ' (সঠিক)' : ' (১০–৩০ সেকেন্ড প্রয়োজন)'
                    }`
                  : ''}
              </span>
            )}
          </div>

          {sample.url && (
            <audio src={sample.url} controls className="w-full" />
          )}
        </div>

        {/* Step 2: Consent Verification */}
        <div className="mt-6 space-y-3 border-t border-[var(--rts-line)] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-base text-[var(--rts-ink)]">
              <span className="font-bold">২. সম্মতি:</span> একই মাইকে নিচের বাক্যটি হুবহু পড়ুন
            </p>
            {activeRec === 'consent' && (
              <span className="font-mono-nums text-sm font-semibold text-red-600 dark:text-red-400">
                {formatTime(recSeconds)}
              </span>
            )}
          </div>

          <select
            aria-label="সম্মতির ভাষা"
            value={consentLang}
            onChange={(e) => setConsentLang(e.target.value as ConsentLangId)}
            className="w-full cursor-pointer rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-3.5 py-2.5 text-base text-[var(--rts-ink)]"
          >
            <option value="bn">বাংলা</option>
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </select>

          <blockquote
            dir={phrase.dir}
            className={`rounded-lg border border-[var(--rts-line)] bg-[var(--rts-subtle)] p-4 text-base text-[var(--rts-ink)] ${phrase.fontClass}`}
          >
            {phrase.text}
          </blockquote>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => startRec('consent')}
              className={`inline-flex min-h-[42px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                activeRec === 'consent'
                  ? 'border-red-500 bg-red-600 text-white hover:bg-red-700'
                  : 'border-[var(--rts-line)] bg-[var(--rts-card)] text-[var(--rts-ink)] hover:bg-[var(--rts-subtle)]'
              }`}
            >
              {activeRec === 'consent' ? (
                <>
                  <Square className="h-4 w-4 fill-current" />
                  <span>থামান</span>
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4 text-[var(--rts-accent)]" />
                  <span>{consent.blob ? 'আবার রেকর্ড' : 'রেকর্ড'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => consentFileRef.current?.click()}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-[var(--rts-line)] bg-[var(--rts-bg)] px-4 py-2 text-sm font-medium text-[var(--rts-ink)] hover:bg-[var(--rts-subtle)]"
            >
              <Upload className="h-4 w-4" />
              <span>ফাইল নির্বাচন</span>
            </button>
            <input
              ref={consentFileRef}
              type="file"
              accept="audio/*"
              onChange={(e) => handleFile('consent', e.target.files?.[0])}
              className="hidden"
              aria-label="সম্মতির ফাইল"
            />

            {consent.label && (
              <span className="text-xs text-[var(--rts-mute)]">{consent.label}</span>
            )}
          </div>

          {consent.url && (
            <audio src={consent.url} controls className="w-full" />
          )}
        </div>

        {/* Declaration & submit */}
        <div className="mt-6 space-y-4 border-t border-[var(--rts-line)] pt-5">
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-[var(--rts-ink)]">
            <input
              type="checkbox"
              checked={adultConfirmed}
              onChange={(e) => setAdultConfirmed(e.target.checked)}
              className="mt-1 h-4 w-4 cursor-pointer accent-[var(--rts-accent)]"
            />
            <span>আমি প্রাপ্তবয়স্ক এবং এটি আমার নিজের কণ্ঠ</span>
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting || activeRec !== null}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg bg-[var(--rts-accent)] px-6 py-2.5 text-base font-bold text-[var(--rts-on-accent)] transition-colors hover:bg-[var(--rts-accent-hover)] disabled:cursor-not-allowed disabled:opacity-55"
            >
              {submitting ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <UserCheck className="h-5 w-5" />
              )}
              <span>{submitting ? 'ক্লোন তৈরি হচ্ছে…' : 'কণ্ঠ ক্লোন করুন'}</span>
            </button>
            {submitStep && <span className="text-sm text-[var(--rts-mute)]">{submitStep}</span>}
          </div>
        </div>
      </section>

      {/* Saved custom voices */}
      <section className="rounded-xl border border-[var(--rts-line)] bg-[var(--rts-card)] p-5 sm:p-6">
        <div className="mb-4 flex items-baseline justify-between gap-2">
          <h3 className="text-base font-bold text-[var(--rts-ink)]">
            সংরক্ষিত ক্লোন কণ্ঠ
          </h3>
          <span className="text-xs text-[var(--rts-mute)] font-mono-nums">
            {formatBnDigits(customVoices.length)} টি
          </span>
        </div>

        {customVoices.length === 0 ? (
          <p className="py-4 text-sm text-[var(--rts-mute)]">
            এখনও কোনো ক্লোন কণ্ঠ তৈরি হয়নি। উপরের দুটি ধাপ সম্পন্ন করে প্রথম কণ্ঠটি যোগ করুন।
          </p>
        ) : (
          <div className="divide-y divide-[var(--rts-line)]">
            {customVoices.map((v) => (
              <div
                key={v.id}
                className="flex flex-col justify-between gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[var(--rts-ink)]">★ {v.name}</span>
                    <span className="text-xs text-[var(--rts-mute)]">
                      {v.genderLabelBn} · মূল: {v.baseVoice} · {formatBnDigits(v.sampleSeconds)} সে.
                    </span>
                    {v.consentVerified && (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        সম্মতি যাচাইকৃত
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--rts-mute)]">{v.summaryBn}</p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onUseVoice(v.id)}
                    className="cursor-pointer whitespace-nowrap rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-3 py-1.5 text-sm font-medium text-[var(--rts-ink)] hover:bg-[var(--rts-subtle)]"
                  >
                    ব্যবহার করুন
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (confirmDeleteId !== v.id) {
                        setConfirmDeleteId(v.id);
                        onNotify('মুছতে বোতামটি আবার চাপুন।');
                        return;
                      }
                      try {
                        await onDeleteVoice(v.id);
                        setConfirmDeleteId(null);
                        onNotify('ক্লোন কণ্ঠটি মুছে ফেলা হয়েছে।');
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।', true);
                      }
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                      confirmDeleteId === v.id
                        ? 'border-red-500 bg-red-600 text-white'
                        : 'border-[var(--rts-line)] bg-[var(--rts-card)] text-[var(--rts-ink)] hover:border-red-400 hover:text-red-600 dark:hover:text-red-400'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{confirmDeleteId === v.id ? 'নিশ্চিত?' : 'মুছুন'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
