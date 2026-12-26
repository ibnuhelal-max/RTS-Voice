import { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Loader2,
  SpellCheck,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  BASE_VOICES,
  LANGUAGE_MODES,
  SLOT_LABELS,
  TONE_OPTIONS,
  type CustomVoice,
  type GeneratedTake,
  type LanguageModeId,
  type SpellCheckResult,
  type ToneId,
  type VoiceSlot,
} from '../types/voice';
import { apiFetch, formatBnDigits } from '../utils/audio';
import { AudioPlayer } from './AudioPlayer';

interface VoiceOverTabProps {
  customVoices: CustomVoice[];
  selectedVoice: string;
  onSelectVoice: (voiceId: string) => void;
  pinnedSlots: Record<VoiceSlot, string>;
  onPinSlot: (slot: VoiceSlot, voiceId: string) => void;
  onDeleteVoice: (voiceId: string) => Promise<void>;
  text: string;
  onChangeText: (value: string) => void;
  lang: LanguageModeId;
  onChangeLang: (lang: LanguageModeId) => void;
  tone: ToneId;
  onChangeTone: (tone: ToneId) => void;
  speed: number;
  onChangeSpeed: (speed: number) => void;
  latestAudio: { url: string; label: string; langLabel: string; toneLabel: string } | null;
  history: GeneratedTake[];
  onGenerated: (take: GeneratedTake) => void;
  onUpdateTakeDuration: (id: string, durationSec: number) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const MAX_CHARS = 4900;

export function VoiceOverTab({
  customVoices,
  selectedVoice,
  onSelectVoice,
  pinnedSlots,
  onPinSlot,
  onDeleteVoice,
  text,
  onChangeText,
  lang,
  onChangeLang,
  tone,
  onChangeTone,
  speed,
  onChangeSpeed,
  latestAudio,
  history,
  onGenerated,
  onUpdateTakeDuration,
  onNotify,
}: VoiceOverTabProps) {
  const [slotTarget, setSlotTarget] = useState<VoiceSlot>('male');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [spellLoading, setSpellLoading] = useState(false);
  const [spellResult, setSpellResult] = useState<SpellCheckResult | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const activeLangMeta = useMemo(
    () => LANGUAGE_MODES.find((l) => l.id === lang) ?? LANGUAGE_MODES[0],
    [lang]
  );

  const activeCustomVoice = useMemo(
    () => customVoices.find((v) => v.id === selectedVoice) ?? null,
    [customVoices, selectedVoice]
  );

  const activeVoiceLabel = useMemo(() => {
    if (activeCustomVoice) return `★ ${activeCustomVoice.name}`;
    return BASE_VOICES.find((v) => v.id === selectedVoice)?.label ?? selectedVoice;
  }, [activeCustomVoice, selectedVoice]);

  const handleVoiceChange = (value: string) => {
    onSelectVoice(value);
    setConfirmDeleteId(null);
  };

  const handleUseSlot = (slot: VoiceSlot) => {
    const savedId = pinnedSlots[slot];
    if (!savedId) {
      onNotify(`আগে একটি কণ্ঠ বেছে '${SLOT_LABELS[slot]} হিসেবে' সংরক্ষণ করুন।`);
      return;
    }
    const exists =
      BASE_VOICES.some((v) => v.id === savedId) || customVoices.some((v) => v.id === savedId);
    if (!exists) {
      onNotify(`${SLOT_LABELS[slot]} ঘরে সংরক্ষিত কণ্ঠটি এখন তালিকায় নেই।`);
      return;
    }
    onSelectVoice(savedId);
    setConfirmDeleteId(null);
    onNotify(`${SLOT_LABELS[slot]} কণ্ঠ নির্বাচিত হয়েছে।`);
  };

  const handlePinCurrent = () => {
    onPinSlot(slotTarget, selectedVoice);
    onNotify(`'${activeVoiceLabel}' কণ্ঠটি ${SLOT_LABELS[slotTarget]} হিসেবে সংরক্ষিত হয়েছে।`);
  };

  const handleDeleteClick = async () => {
    if (!activeCustomVoice) {
      onNotify('শুধুমাত্র আপনার তৈরি ক্লোন কণ্ঠ (★) মোছা যাবে।');
      return;
    }
    if (confirmDeleteId !== activeCustomVoice.id) {
      setConfirmDeleteId(activeCustomVoice.id);
      onNotify('মুছে ফেলতে বোতামটি আরেকবার চাপুন।');
      return;
    }
    setDeleting(true);
    try {
      await onDeleteVoice(activeCustomVoice.id);
      setConfirmDeleteId(null);
      onNotify('ক্লোন কণ্ঠটি মুছে ফেলা হয়েছে।');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।', true);
    } finally {
      setDeleting(false);
    }
  };

  const handleSpellCheck = async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      onNotify('বানান যাচাইয়ের জন্য আগে কিছু লেখা লিখুন।', true);
      return;
    }
    setSpellLoading(true);
    onNotify('বানান ও ব্যাকরণ যাচাই হচ্ছে…');
    try {
      const resp = await apiFetch('/api/spell', {
        method: 'POST',
        body: JSON.stringify({ text: trimmed, lang }),
      });
      const result = (await resp.json()) as SpellCheckResult;
      setSpellResult(result);
      onNotify('সংশোধিত লেখা মিলিয়ে দেখুন।');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'বানান যাচাই করা যায়নি।', true);
    } finally {
      setSpellLoading(false);
    }
  };

  const handleApplySpellFix = () => {
    if (!spellResult) return;
    onChangeText(spellResult.text);
    setSpellResult(null);
    onNotify('সংশোধিত লেখাটি মূল বাক্সে বসানো হয়েছে।');
  };

  const handleGenerate = async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      onNotify('কণ্ঠ তৈরি করতে আগে কিছু লেখা লিখুন।', true);
      return;
    }
    setSpeaking(true);
    onNotify('ভয়েস ওভার তৈরি হচ্ছে…');
    try {
      const toneMeta = TONE_OPTIONS.find((t) => t.id === tone) ?? TONE_OPTIONS[0];
      const resp = await apiFetch('/api/speak', {
        method: 'POST',
        body: JSON.stringify({
          voice: selectedVoice,
          text: trimmed,
          lang,
          tone,
          style: [
            toneMeta.styleHint,
            activeLangMeta.islamic ? 'solemn, dignified Islamic sermon delivery' : '',
          ]
            .filter(Boolean)
            .join(', '),
        }),
      });
      const wavBlob = await resp.blob();
      const audioUrl = URL.createObjectURL(wavBlob);
      const take: GeneratedTake = {
        id: `take_${Date.now()}`,
        textSnippet: trimmed.length > 72 ? `${trimmed.slice(0, 72)}…` : trimmed,
        voiceLabel: activeVoiceLabel,
        langLabel: activeLangMeta.shortLabel,
        toneLabel: toneMeta.label,
        durationSec: 0,
        audioUrl,
        createdAt: new Date().toISOString(),
      };
      onGenerated(take);
      onNotify('ভয়েস ওভার তৈরি হয়েছে।');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'কণ্ঠ তৈরি করা যায়নি।', true);
    } finally {
      setSpeaking(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[var(--rts-line)] bg-[var(--rts-card)] p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-bold tracking-tight text-[var(--rts-ink)] sm:text-2xl">
            লেখা থেকে কণ্ঠ
          </h2>
          <span className="text-xs text-[var(--rts-mute)]">
            Google-এর প্রস্তুত কণ্ঠ ও কাস্টম ভয়েস ডিজাইন · WAV ২৪ kHz
          </span>
        </div>

        {/* Saved voice slots row */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-sm font-medium text-[var(--rts-mute)]">সংরক্ষিত:</span>
          {(['male', 'female', 'child'] as VoiceSlot[]).map((slot) => {
            const pinnedId = pinnedSlots[slot];
            const isActive = Boolean(pinnedId && pinnedId === selectedVoice);
            return (
              <button
                key={slot}
                type="button"
                onClick={() => handleUseSlot(slot)}
                title={
                  slot === 'child'
                    ? 'আলাদা শিশুকণ্ঠ নেই; Leda কণ্ঠটি তারুণ্যময় হিসেবে সংরক্ষণ করতে পারেন'
                    : `${SLOT_LABELS[slot]} হিসেবে সংরক্ষিত কণ্ঠ নির্বাচন করুন`
                }
                className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? 'border-[var(--rts-accent)] bg-[var(--rts-accent)] text-[var(--rts-on-accent)]'
                    : 'border-[var(--rts-line)] bg-[var(--rts-card)] text-[var(--rts-ink)] hover:bg-[var(--rts-subtle)]'
                }`}
              >
                <span>{SLOT_LABELS[slot]}</span>
                {pinnedId && !isActive && (
                  <span className="text-xs opacity-65" aria-hidden="true">
                    •
                  </span>
                )}
              </button>
            );
          })}
          <span className="ml-auto hidden text-xs text-[var(--rts-mute)] sm:inline">
            আলাদা শিশুকণ্ঠ নেই; কিশোরসুলভ কণ্ঠের জন্য Leda বেছে নিন
          </span>
        </div>

        {/* Voice selector + pin/delete controls */}
        <div className="space-y-3 border-b border-[var(--rts-line)] pb-5">
          <div>
            <label htmlFor="rts-voice-select" className="sr-only">
              কণ্ঠ নির্বাচন করুন
            </label>
            <select
              id="rts-voice-select"
              value={selectedVoice}
              onChange={(e) => handleVoiceChange(e.target.value)}
              className="w-full cursor-pointer rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-3.5 py-2.5 text-base text-[var(--rts-ink)] transition-colors hover:border-[var(--rts-accent)]"
            >
              {customVoices.length > 0 && (
                <optgroup label="আপনার ক্লোন ও ডিজাইন কণ্ঠ">
                  {customVoices.map((v) => (
                    <option key={v.id} value={v.id}>
                      ★ {v.name} ({v.genderLabelBn})
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="প্রস্তুত কণ্ঠ">
                {BASE_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} — {v.note}
                  </option>
                ))}
              </optgroup>
            </select>
            {activeCustomVoice && (
              <p className="mt-2 text-xs text-[var(--rts-mute)]">
                ভয়েস ডিজাইন প্রোফাইল: {activeCustomVoice.summaryBn} · মূল কণ্ঠ:{' '}
                {activeCustomVoice.baseVoice} · সম্মতি যাচাইকৃত
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePinCurrent}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-3.5 py-2 text-sm font-medium text-[var(--rts-ink)] transition-colors hover:bg-[var(--rts-subtle)]"
            >
              <BookmarkPlus className="h-4 w-4" />
              <span>এই কণ্ঠ সংরক্ষণ</span>
            </button>

            <select
              aria-label="কোন ঘরে সংরক্ষণ করবেন"
              value={slotTarget}
              onChange={(e) => setSlotTarget(e.target.value as VoiceSlot)}
              className="cursor-pointer rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-3 py-2 text-sm text-[var(--rts-ink)]"
            >
              <option value="male">পুরুষ হিসেবে</option>
              <option value="female">মহিলা হিসেবে</option>
              <option value="child">শিশু হিসেবে</option>
            </select>

            <button
              type="button"
              onClick={handleDeleteClick}
              disabled={!activeCustomVoice || deleting}
              className={`ml-auto inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                confirmDeleteId === activeCustomVoice?.id && activeCustomVoice
                  ? 'border-red-500 bg-red-600 text-white hover:bg-red-700'
                  : 'border-[var(--rts-line)] bg-[var(--rts-card)] text-[var(--rts-ink)] hover:border-red-400 hover:text-red-600 dark:hover:text-red-400'
              }`}
            >
              {deleting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              <span>
                {confirmDeleteId === activeCustomVoice?.id && activeCustomVoice
                  ? 'নিশ্চিত করতে আবার চাপুন'
                  : 'নির্বাচিত ক্লোন মুছুন'}
              </span>
            </button>
          </div>
        </div>

        {/* Language & Style selector */}
        <div className="mt-5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="rts-lang-select" className="text-sm font-medium text-[var(--rts-mute)]">
              ভাষা ও বয়ানের ধরন
            </label>
            <button
              type="button"
              onClick={() => onChangeText(activeLangMeta.sampleText)}
              className="cursor-pointer whitespace-nowrap text-xs font-medium text-[var(--rts-accent)] underline-offset-4 hover:underline"
            >
              নমুনা লেখা বসান
            </button>
          </div>
          <select
            id="rts-lang-select"
            value={lang}
            onChange={(e) => onChangeLang(e.target.value as LanguageModeId)}
            className="w-full cursor-pointer rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-3.5 py-2.5 text-base text-[var(--rts-ink)]"
          >
            {LANGUAGE_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          {activeLangMeta.islamic && (
            <p className="text-xs text-[var(--rts-mute)]">
              ইসলামিক গাম্ভীর্যপূর্ণ ভঙ্গিতে পরিমিত বিরতিসহ পরিবেশনার নির্দেশনা যুক্ত থাকবে। ফলাফল শুনে যাচাই করে নিন।
            </p>
          )}
        </div>

        {/* Script textarea */}
        <div className="mt-4">
          <label htmlFor="rts-script-text" className="sr-only">
            ভয়েস ওভারের লেখা
          </label>
          <textarea
            id="rts-script-text"
            rows={6}
            maxLength={MAX_CHARS}
            value={text}
            onChange={(e) => onChangeText(e.target.value)}
            lang={activeLangMeta.bcp47.split('-')[0]}
            dir={activeLangMeta.dir}
            placeholder="এখানে লিখুন"
            className={`w-full resize-y rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] p-4 text-base text-[var(--rts-ink)] placeholder:text-[var(--rts-mute)] ${activeLangMeta.fontClass}`}
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSpellCheck}
                disabled={spellLoading || !text.trim()}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-3.5 py-2 text-sm font-medium text-[var(--rts-ink)] transition-colors hover:bg-[var(--rts-subtle)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {spellLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <SpellCheck className="h-4 w-4" />
                )}
                <span>বানান যাচাই</span>
              </button>
              {text.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeText('');
                    setSpellResult(null);
                  }}
                  className="cursor-pointer whitespace-nowrap px-2 py-2 text-sm text-[var(--rts-mute)] hover:text-[var(--rts-ink)]"
                >
                  মুছে ফেলুন
                </button>
              )}
            </div>
            <span className="text-xs text-[var(--rts-mute)] font-mono-nums">
              {formatBnDigits(text.length)} / {formatBnDigits(MAX_CHARS)} অক্ষর
            </span>
          </div>
        </div>

        {/* Spell Check comparison panel */}
        {spellResult && (
          <div className="mt-4 rounded-xl border border-[var(--rts-line)] bg-[var(--rts-subtle)] p-4">
            <div className="mb-2 flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--rts-ink)]">সংশোধিত লেখা</h3>
                <p className="text-xs text-[var(--rts-mute)]">{spellResult.note}</p>
              </div>
              <button
                type="button"
                onClick={() => setSpellResult(null)}
                aria-label="বানান সংশোধন বন্ধ করুন"
                className="cursor-pointer rounded-md p-1 text-[var(--rts-mute)] hover:bg-[var(--rts-card)] hover:text-[var(--rts-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              rows={5}
              value={spellResult.text}
              onChange={(e) => setSpellResult({ ...spellResult, text: e.target.value })}
              dir={activeLangMeta.dir}
              aria-label="সংশোধিত লেখা"
              className={`w-full resize-y rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] p-3 text-base text-[var(--rts-ink)] ${activeLangMeta.fontClass}`}
            />
            {spellResult.changes.length > 0 && (
              <ul className="mt-2.5 list-inside list-disc space-y-1 text-xs text-[var(--rts-mute)]">
                {spellResult.changes.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleApplySpellFix}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--rts-accent)] px-4 py-2 text-sm font-semibold text-[var(--rts-on-accent)] transition-colors hover:bg-[var(--rts-accent-hover)]"
              >
                <Check className="h-4 w-4" />
                <span>সংশোধনটি গ্রহণ করুন</span>
              </button>
              <button
                type="button"
                onClick={() => setSpellResult(null)}
                className="cursor-pointer whitespace-nowrap rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-4 py-2 text-sm font-medium text-[var(--rts-ink)] hover:bg-[var(--rts-subtle)]"
              >
                বাতিল
              </button>
            </div>
          </div>
        )}

        {/* Tone & playback speed controls */}
        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="rts-tone-select" className="mb-1.5 block text-sm font-medium text-[var(--rts-mute)]">
              ভঙ্গি
            </label>
            <select
              id="rts-tone-select"
              value={tone}
              onChange={(e) => onChangeTone(e.target.value as ToneId)}
              className="w-full cursor-pointer rounded-lg border border-[var(--rts-line)] bg-[var(--rts-card)] px-3.5 py-2.5 text-base text-[var(--rts-ink)]"
            >
              {TONE_OPTIONS.map((t) => (
                <option key={t.id || 'default'} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <label htmlFor="rts-speed-range" className="text-sm font-medium text-[var(--rts-mute)]">
                শোনার গতি (প্লেব্যাক)
              </label>
              <span className="font-mono-nums text-sm font-semibold text-[var(--rts-ink)]">
                {speed.toFixed(1)}×
              </span>
            </div>
            <div className="pt-2">
              <input
                id="rts-speed-range"
                type="range"
                min={0.7}
                max={1.3}
                step={0.1}
                value={speed}
                onChange={(e) => onChangeSpeed(parseFloat(e.target.value))}
                className="rts-slider"
              />
              <div className="mt-1.5 flex justify-between text-xs text-[var(--rts-mute)] font-mono-nums">
                <span>0.7×</span>
                <span>1.0×</span>
                <span>1.3×</span>
              </div>
            </div>
          </div>
        </div>

        {/* Primary CTA */}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={speaking || !text.trim()}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg bg-[var(--rts-accent)] px-6 py-2.5 text-base font-bold text-[var(--rts-on-accent)] transition-colors hover:bg-[var(--rts-accent-hover)] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {speaking ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Volume2 className="h-5 w-5" />
            )}
            <span>{speaking ? 'কণ্ঠ তৈরি হচ্ছে…' : 'কণ্ঠ তৈরি করুন'}</span>
          </button>
          <span className="text-xs text-[var(--rts-mute)]">
            {activeVoiceLabel} · {activeLangMeta.shortLabel}
          </span>
        </div>

        {/* Active generated audio player */}
        {latestAudio && (
          <div className="mt-6">
            <AudioPlayer
              src={latestAudio.url}
              playbackRate={speed}
              downloadName="rts-voice.wav"
              label={`${latestAudio.label} · ${latestAudio.langLabel} · ${latestAudio.toneLabel}`}
              onDuration={(d) => {
                if (history[0] && history[0].audioUrl === latestAudio.url) {
                  onUpdateTakeDuration(history[0].id, d);
                }
              }}
            />
          </div>
        )}
      </section>

      {/* Recent session takes */}
      {history.length > 1 && (
        <section className="rounded-xl border border-[var(--rts-line)] bg-[var(--rts-card)] p-5 sm:p-6">
          <h3 className="mb-4 text-base font-bold text-[var(--rts-ink)]">
            সাম্প্রতিক ভয়েস ওভার
          </h3>
          <div className="divide-y divide-[var(--rts-line)]">
            {history.slice(1, 5).map((item) => (
              <div key={item.id} className="space-y-2.5 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--rts-mute)]">
                  <p className="truncate font-medium text-[var(--rts-ink)]">{item.textSnippet}</p>
                  <span className="shrink-0">
                    {item.voiceLabel} · {item.langLabel}
                  </span>
                </div>
                <AudioPlayer
                  src={item.audioUrl}
                  playbackRate={speed}
                  downloadName={`rts-voice-${item.id}.wav`}
                  compact
                />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
