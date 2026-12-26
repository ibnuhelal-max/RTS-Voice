export type TabId = 'tts' | 'stt' | 'cl';

export type VoiceSlot = 'male' | 'female' | 'child';

export type BaseVoiceId = 'Puck' | 'Charon' | 'Fenrir' | 'Kore' | 'Zephyr' | 'Leda';

export type LanguageModeId =
  | 'bn'
  | 'ar'
  | 'ur'
  | 'en'
  | 'bn-i'
  | 'ar-i'
  | 'ur-i'
  | 'en-i'
  | 'mix-i';

export type ConsentLangId = 'bn' | 'ar' | 'en';

export type ToneId = '' | 'calm' | 'excited' | 'whispering';

export interface CustomVoice {
  id: string;
  name: string;
  baseVoice: BaseVoiceId;
  personaStyle: string;
  summaryBn: string;
  genderLabelBn: string;
  consentLang: ConsentLangId;
  consentVerified: boolean;
  sampleSeconds: number;
  createdAt: string;
}

export interface SpellCheckResult {
  text: string;
  changes: string[];
  note: string;
}

export interface GeneratedTake {
  id: string;
  textSnippet: string;
  voiceLabel: string;
  langLabel: string;
  toneLabel: string;
  durationSec: number;
  audioUrl: string;
  createdAt: string;
}

export interface BaseVoiceOption {
  id: BaseVoiceId;
  label: string;
  group: 'male' | 'female' | 'youth';
  note: string;
}

export const BASE_VOICES: BaseVoiceOption[] = [
  { id: 'Puck', label: 'পুরুষ কণ্ঠ: Puck', group: 'male', note: 'উষ্ণ ও স্পষ্ট বর্ণনা' },
  { id: 'Charon', label: 'পুরুষ কণ্ঠ: Charon', group: 'male', note: 'গভীর ও গাম্ভীর্যপূর্ণ' },
  { id: 'Fenrir', label: 'পুরুষ কণ্ঠ: Fenrir', group: 'male', note: 'দৃঢ় ও প্রত্যয়ী' },
  { id: 'Kore', label: 'মহিলা কণ্ঠ: Kore', group: 'female', note: 'স্বাভাবিক ও সুললিত' },
  { id: 'Zephyr', label: 'মহিলা কণ্ঠ: Zephyr', group: 'female', note: 'হালকা ও প্রাঞ্জল' },
  { id: 'Leda', label: 'তারুণ্যময় কণ্ঠ: Leda', group: 'youth', note: 'কোমল ও কিশোরসুলভ' },
];

export interface LanguageModeOption {
  id: LanguageModeId;
  label: string;
  shortLabel: string;
  bcp47: string;
  dir: 'ltr' | 'rtl' | 'auto';
  fontClass: string;
  islamic: boolean;
  sampleText: string;
}

export const LANGUAGE_MODES: LanguageModeOption[] = [
  {
    id: 'bn',
    label: 'শুদ্ধ প্রমিত বাংলা',
    shortLabel: 'প্রমিত বাংলা',
    bcp47: 'bn-BD',
    dir: 'auto',
    fontClass: '',
    islamic: false,
    sampleText: 'আসসালামু আলাইকুম। RTS Voice-এ আপনাকে স্বাগতম। এখন আপনার লেখা থেকে স্পষ্ট ও স্বাভাবিক বাংলা ভয়েস ওভার তৈরি করুন।',
  },
  {
    id: 'ar',
    label: 'العربية',
    shortLabel: 'আরবি',
    bcp47: 'ar-SA',
    dir: 'rtl',
    fontClass: 'font-arabic',
    islamic: false,
    sampleText: 'السلام عليكم ورحمة الله وبركاته، أهلاً بكم في استوديو RTS Voice لصناعة الصوت العربي الواضح.',
  },
  {
    id: 'ur',
    label: 'اردو',
    shortLabel: 'উর্দু',
    bcp47: 'ur-PK',
    dir: 'rtl',
    fontClass: 'font-urdu',
    islamic: false,
    sampleText: 'السلام علیکم ورحمۃ اللہ وبرکاتہ، آر ٹی ایس وائس میں آپ کو خوش آمدید کہتے ہیں۔',
  },
  {
    id: 'en',
    label: 'English',
    shortLabel: 'ইংরেজি',
    bcp47: 'en-US',
    dir: 'ltr',
    fontClass: '',
    islamic: false,
    sampleText: 'Welcome to RTS Voice. Convert your written script into crisp, natural studio narration in seconds.',
  },
  {
    id: 'bn-i',
    label: 'ইসলামিক গাম্ভীর্যপূর্ণ বাংলা',
    shortLabel: 'গাম্ভীর্যপূর্ণ বাংলা',
    bcp47: 'bn-BD',
    dir: 'auto',
    fontClass: '',
    islamic: true,
    sampleText: 'সম্মানিত সুধী, জীবন ক্ষণস্থায়ী। আসুন, আমরা সত্য ও ন্যায়ের পথে অবিচল থাকি এবং পরস্পরের প্রতি সহমর্মিতা ও দয়াশীল হই।',
  },
  {
    id: 'ar-i',
    label: 'ইসলামিক গাম্ভীর্যপূর্ণ আরবি',
    shortLabel: 'গাম্ভীর্যপূর্ণ আরবি',
    bcp47: 'ar-SA',
    dir: 'rtl',
    fontClass: 'font-arabic',
    islamic: true,
    sampleText: 'الحمد لله رب العالمين، والصلاة والسلام على أشرف الأنبياء والمرسلين، نبينا محمد وعلى آله وصحبه أجمعين.',
  },
  {
    id: 'ur-i',
    label: 'ইসলামিক গাম্ভীর্যপূর্ণ উর্দু',
    shortLabel: 'গাম্ভীর্যপূর্ণ উর্দু',
    bcp47: 'ur-PK',
    dir: 'rtl',
    fontClass: 'font-urdu',
    islamic: true,
    sampleText: 'میرے عزیز دوستو، اخلاص اور تقویٰ ہی انسان کی اصل کامیابی کا راستہ ہے۔',
  },
  {
    id: 'en-i',
    label: 'ইসলামিক গাম্ভীর্যপূর্ণ ইংরেজি',
    shortLabel: 'গাম্ভীর্যপূর্ণ ইংরেজি',
    bcp47: 'en-US',
    dir: 'ltr',
    fontClass: '',
    islamic: true,
    sampleText: 'Dear brothers and sisters, patience and gratitude are the quiet pillars of a peaceful heart.',
  },
  {
    id: 'mix-i',
    label: 'মিশ্র ভাষা (বয়ানের ভঙ্গি)',
    shortLabel: 'মিশ্র বয়ান',
    bcp47: 'bn-BD',
    dir: 'auto',
    fontClass: '',
    islamic: true,
    sampleText: 'বিসমিল্লাহির রাহমানির রাহীম। আজকের আলোচনাটি আমাদের জীবনের অত্যন্ত গুরুত্বপূর্ণ একটি দিক নিয়ে—আল্লাহর ওপর তাওয়াক্কুল বা পরিপূর্ণ ভরসা।',
  },
];

export const TONE_OPTIONS: { id: ToneId; label: string; styleHint: string }[] = [
  { id: '', label: 'স্বাভাবিক', styleHint: '' },
  { id: 'calm', label: 'শান্ত', styleHint: 'calm, gentle, unhurried' },
  { id: 'excited', label: 'উচ্ছ্বসিত', styleHint: 'warm, enthusiastic, uplifting' },
  { id: 'whispering', label: 'ফিসফিস', styleHint: 'soft, quiet whispering' },
];

export const CONSENT_PHRASES: Record<ConsentLangId, { label: string; text: string; dir: 'ltr' | 'rtl' | 'auto'; fontClass: string }> = {
  bn: {
    label: 'বাংলা',
    text: 'আমি এই ভয়েসের মালিক এবং আমি একটি সিন্থেটিক ভয়েস মডেল তৈরি করতে এই ভয়েস ব্যবহার করে Google-এর সাথে সম্মতি দিচ্ছি।',
    dir: 'auto',
    fontClass: '',
  },
  ar: {
    label: 'العربية',
    text: 'أنا مالك هذا الصوت وأوافق على أن تستخدم Google هذا الصوت لإنشاء نموذج صوتي اصطناعي.',
    dir: 'rtl',
    fontClass: 'font-arabic',
  },
  en: {
    label: 'English',
    text: 'I am the owner of this voice and I consent to Google using this voice to create a synthetic voice model.',
    dir: 'ltr',
    fontClass: '',
  },
};

export const SLOT_LABELS: Record<VoiceSlot, string> = {
  male: 'পুরুষ',
  female: 'মহিলা',
  child: 'শিশু',
};

export const SLOT_STORAGE_KEYS: Record<VoiceSlot, string> = {
  male: 'rts-male',
  female: 'rts-female',
  child: 'rts-child',
};
