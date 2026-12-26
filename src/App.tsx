import { useCallback, useEffect, useState } from 'react';
import {
  Mail,
  MessageCircle,
  Mic,
  Moon,
  Sun,
  UserCheck,
  Volume2,
  X,
} from 'lucide-react';
import {
  SLOT_STORAGE_KEYS,
  type CustomVoice,
  type GeneratedTake,
  type LanguageModeId,
  type TabId,
  type ToneId,
  type VoiceSlot,
} from './types/voice';
import { apiFetch } from './utils/audio';
import { VoiceOverTab } from './components/VoiceOverTab';
import { SpeechToTextTab } from './components/SpeechToTextTab';
import { VoiceCloneTab } from './components/VoiceCloneTab';

function readInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem('rts-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage errors
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readPinnedSlots(): Record<VoiceSlot, string> {
  const read = (key: string) => {
    try {
      return localStorage.getItem(key) || '';
    } catch {
      return '';
    }
  };
  return {
    male: read(SLOT_STORAGE_KEYS.male),
    female: read(SLOT_STORAGE_KEYS.female),
    child: read(SLOT_STORAGE_KEYS.child),
  };
}

const NAV_ITEMS: { id: TabId; label: string; icon: typeof Volume2 }[] = [
  { id: 'tts', label: 'ভয়েস ওভার', icon: Volume2 },
  { id: 'stt', label: 'ভয়েস থেকে লেখা', icon: Mic },
  { id: 'cl', label: 'ভয়েস ক্লোন', icon: UserCheck },
];

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(readInitialTheme);
  const [activeTab, setActiveTab] = useState<TabId>('tts');

  const [customVoices, setCustomVoices] = useState<CustomVoice[]>([]);
  const [selectedVoice, setSelectedVoice] = useState<string>('Puck');
  const [pinnedSlots, setPinnedSlots] = useState<Record<VoiceSlot, string>>(readPinnedSlots);

  const [text, setText] = useState('');
  const [lang, setLang] = useState<LanguageModeId>('bn');
  const [tone, setTone] = useState<ToneId>('');
  const [speed, setSpeed] = useState<number>(1.0);

  const [history, setHistory] = useState<GeneratedTake[]>([]);
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('rts-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const notify = useCallback((message: string, isError = false) => {
    setNotice({ text: message, isError });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), notice.isError ? 7000 : 4200);
    return () => window.clearTimeout(t);
  }, [notice]);

  const loadVoices = useCallback(async () => {
    try {
      const resp = await apiFetch('/api/voices');
      const data = (await resp.json()) as CustomVoice[];
      setCustomVoices(Array.isArray(data) ? data : []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'কণ্ঠের তালিকা আনা যায়নি।', true);
    }
  }, [notify]);

  useEffect(() => {
    loadVoices();
  }, [loadVoices]);

  useEffect(() => {
    return () => {
      history.forEach((h) => URL.revokeObjectURL(h.audioUrl));
    };
    // Only revoke on unmount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePinSlot = (slot: VoiceSlot, voiceId: string) => {
    try {
      localStorage.setItem(SLOT_STORAGE_KEYS[slot], voiceId);
    } catch {
      notify('সংরক্ষণ করা গেল না।', true);
      return;
    }
    setPinnedSlots((prev) => ({ ...prev, [slot]: voiceId }));
  };

  const handleDeleteVoice = async (voiceId: string) => {
    await apiFetch(`/api/voices/${encodeURIComponent(voiceId)}`, { method: 'DELETE' });
    setCustomVoices((prev) => prev.filter((v) => v.id !== voiceId));
    if (selectedVoice === voiceId) {
      setSelectedVoice('Puck');
    }
    setPinnedSlots((prev) => {
      const next = { ...prev };
      (['male', 'female', 'child'] as VoiceSlot[]).forEach((slot) => {
        if (next[slot] === voiceId) {
          next[slot] = '';
          try {
            localStorage.removeItem(SLOT_STORAGE_KEYS[slot]);
          } catch {
            // ignore
          }
        }
      });
      return next;
    });
  };

  const handleVoiceCreated = (voice: CustomVoice) => {
    setCustomVoices((prev) => [voice, ...prev]);
    setSelectedVoice(voice.id);
  };

  const handleUseVoiceFromClone = (voiceId: string) => {
    setSelectedVoice(voiceId);
    setActiveTab('tts');
    notify('নির্বাচিত ক্লোন কণ্ঠটি ভয়েস ওভারে যুক্ত হয়েছে।');
  };

  const handleSendToVoiceOver = (transcript: string) => {
    setText((prev) => (prev.trim() ? `${prev.trim()}\n${transcript.trim()}` : transcript.trim()));
    setActiveTab('tts');
    notify('ভয়েস ওভারের বাক্সে লেখা এসেছে।');
  };

  const handleGenerated = (take: GeneratedTake) => {
    setHistory((prev) => [take, ...prev].slice(0, 8));
  };

  const handleUpdateTakeDuration = useCallback((id: string, durationSec: number) => {
    setHistory((prev) =>
      prev.map((item) => (item.id === id ? { ...item, durationSec } : item))
    );
  }, []);

  const latestTake = history[0] ?? null;

  return (
    <div className="min-h-screen bg-[var(--rts-bg)] text-[var(--rts-ink)] md:grid md:grid-cols-[260px_minmax(0,1fr)]">
      {/* Sidebar (Desktop) / Compact Top Header (Mobile) */}
      <aside className="flex flex-col bg-[var(--rts-side)] px-4 py-5 text-white md:sticky md:top-0 md:h-screen md:px-5 md:py-7">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="inline-block border-b-4 border-[var(--rts-gold)] pb-1 text-3xl font-bold leading-none tracking-tight text-white">
              RTS Voice
            </h1>
            <p className="mt-3 text-sm leading-snug text-[var(--rts-side-mute)]">
              নিজের কণ্ঠে বাংলা, ইংরেজি, আরবি ও উর্দু
            </p>
          </div>

          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
            aria-label={theme === 'light' ? 'ডার্ক মোড চালু করুন' : 'লাইট মোড চালু করুন'}
            title={theme === 'light' ? 'ডার্ক মোড' : 'লাইট মোড'}
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--rts-side-mute)] transition-colors hover:bg-[var(--rts-side-hover)] hover:text-white md:hidden"
          >
            {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
        </div>

        <nav className="mt-5 grid grid-cols-3 gap-1.5 md:mt-8 md:flex md:flex-col md:gap-1.5" aria-label="প্রধান মেনু">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[42px] cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2 py-2.5 text-center text-sm transition-colors md:justify-start md:px-3.5 md:text-left md:text-base ${
                  active
                    ? 'bg-[var(--rts-gold)] font-bold text-[#14213d]'
                    : 'bg-transparent font-medium text-white hover:bg-[var(--rts-side-hover)]'
                }`}
              >
                <Icon className="hidden h-4 w-4 shrink-0 sm:block" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom sidebar theme switch (desktop) */}
        <div className="mt-auto hidden pt-6 md:block">
          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
            className="flex w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-lg px-3.5 py-2.5 text-sm font-medium text-[var(--rts-side-mute)] transition-colors hover:bg-[var(--rts-side-hover)] hover:text-white"
          >
            {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            <span>{theme === 'light' ? 'ডার্ক মোড' : 'লাইট মোড'}</span>
          </button>
        </div>
      </aside>

      {/* Main Content + Footer */}
      <div className="flex min-w-0 flex-col">
        <main className="w-full max-w-[900px] flex-1 p-3 sm:p-6 md:p-8">
          {activeTab === 'tts' && (
            <VoiceOverTab
              customVoices={customVoices}
              selectedVoice={selectedVoice}
              onSelectVoice={setSelectedVoice}
              pinnedSlots={pinnedSlots}
              onPinSlot={handlePinSlot}
              onDeleteVoice={handleDeleteVoice}
              text={text}
              onChangeText={setText}
              lang={lang}
              onChangeLang={setLang}
              tone={tone}
              onChangeTone={setTone}
              speed={speed}
              onChangeSpeed={setSpeed}
              latestAudio={
                latestTake
                  ? {
                      url: latestTake.audioUrl,
                      label: latestTake.voiceLabel,
                      langLabel: latestTake.langLabel,
                      toneLabel: latestTake.toneLabel,
                    }
                  : null
              }
              history={history}
              onGenerated={handleGenerated}
              onUpdateTakeDuration={handleUpdateTakeDuration}
              onNotify={notify}
            />
          )}

          {activeTab === 'stt' && (
            <SpeechToTextTab
              onSendToVoiceOver={handleSendToVoiceOver}
              onNotify={notify}
            />
          )}

          {activeTab === 'cl' && (
            <VoiceCloneTab
              customVoices={customVoices}
              onCreated={handleVoiceCreated}
              onUseVoice={handleUseVoiceFromClone}
              onDeleteVoice={handleDeleteVoice}
              onNotify={notify}
            />
          )}
        </main>

        {/* Footer matching PDF design */}
        <footer className="w-full max-w-[900px] px-4 pb-8 pt-1 text-sm text-[var(--rts-mute)] sm:px-6 md:px-8">
          <p className="font-medium text-[var(--rts-mute)]">Developed by rahimuddinnet.BD</p>
          <div className="mt-1.5 flex flex-col gap-1">
            <a
              href="mailto:ibnuhelal@gmail.com"
              className="inline-flex w-fit items-center gap-1.5 text-[var(--rts-accent)] underline underline-offset-2 hover:opacity-80"
            >
              <Mail className="h-4 w-4 shrink-0" />
              <span>ibnuhelal@gmail.com</span>
            </a>
            <a
              href="https://wa.me/8801576714719"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit items-center gap-1.5 text-[var(--rts-accent)] underline underline-offset-2 hover:opacity-80"
            >
              <MessageCircle className="h-4 w-4 shrink-0" />
              <span>WhatsApp 01576714719</span>
            </a>
          </div>
        </footer>
      </div>

      {/* Live status toast */}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 right-4 z-50 flex max-w-[min(92vw,420px)] items-start gap-2.5 rounded-lg px-4 py-3 text-sm font-medium shadow-lg ${
            notice.isError
              ? 'bg-red-600 text-white'
              : 'bg-[var(--rts-accent)] text-[var(--rts-on-accent)]'
          }`}
        >
          <span className="flex-1 leading-snug">{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="বার্তা বন্ধ করুন"
            className="cursor-pointer rounded p-0.5 opacity-80 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
