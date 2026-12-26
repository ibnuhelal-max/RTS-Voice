import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Resolve persistent data path strictly inside workspace root
const DATA_DIR = path.resolve(process.cwd(), 'data');
const VOICES_FILE = path.resolve(DATA_DIR, 'voices.json');
if (!VOICES_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid voices storage path.');
}

// Module-scope shared Gemini clients with required telemetry User-Agent header
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

// Dedicated v1beta client for Gemini 3.5 Transcribe and Gemini 3.8 TTS models
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

type BaseVoiceId = 'Puck' | 'Charon' | 'Fenrir' | 'Kore' | 'Zephyr' | 'Leda';
type ConsentLangId = 'bn' | 'ar' | 'en';

interface StoredVoice {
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

const VALID_BASE_VOICES = new Set<BaseVoiceId>([
  'Puck',
  'Charon',
  'Fenrir',
  'Kore',
  'Zephyr',
  'Leda',
]);

const VALID_LANG_MODES: Record<
  string,
  { bcp47: string; name: string; islamic: boolean; mixed?: boolean }
> = {
  bn: { bcp47: 'bn-BD', name: 'Bengali (standard, clear, articulate)', islamic: false },
  ar: { bcp47: 'ar-SA', name: 'Arabic (Modern Standard, crisp pronunciation)', islamic: false },
  ur: { bcp47: 'ur-PK', name: 'Urdu (standard, refined pronunciation)', islamic: false },
  en: { bcp47: 'en-US', name: 'English (clear, natural)', islamic: false },
  'bn-i': { bcp47: 'bn-BD', name: 'Bengali (solemn, dignified Islamic sermon delivery)', islamic: true },
  'ar-i': { bcp47: 'ar-SA', name: 'Arabic (solemn, reverent Islamic sermon and recitation delivery)', islamic: true },
  'ur-i': { bcp47: 'ur-PK', name: 'Urdu (solemn, dignified Islamic bayan delivery)', islamic: true },
  'en-i': { bcp47: 'en-US', name: 'English (solemn, dignified Islamic lecture delivery)', islamic: true },
  'mix-i': {
    bcp47: 'bn-BD',
    name: 'Mixed Bengali, Arabic, Urdu, and English (Islamic bayan sermon style, smooth transitions)',
    islamic: true,
    mixed: true,
  },
};

const VALID_TONES: Record<string, string> = {
  '': '',
  calm: 'calm, gentle, unhurried',
  excited: 'warm, enthusiastic, uplifting',
  whispering: 'soft, intimate whispering',
};

const CONSENT_KEYWORDS: Record<ConsentLangId, string[]> = {
  bn: ['ভয়েস', 'ভয়েসের', 'মালিক', 'সিন্থেটিক', 'মডেল', 'তৈরি', 'ব্যবহার', 'google', 'সম্মতি'],
  ar: ['مالك', 'الصوت', 'أوافق', 'تستخدم', 'google', 'لإنشاء', 'نموذج', 'صوتي', 'اصطناعي'],
  en: ['owner', 'voice', 'consent', 'google', 'using', 'create', 'synthetic', 'model'],
};

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
]);

async function readVoices(): Promise<StoredVoice[]> {
  try {
    const raw = await fs.readFile(VOICES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
}

async function writeVoices(voices: StoredVoice[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmpFile = path.resolve(DATA_DIR, `voices.${crypto.randomUUID()}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp file path.');
  }
  await fs.writeFile(tmpFile, JSON.stringify(voices, null, 2), 'utf8');
  await fs.rename(tmpFile, VOICES_FILE);
}

function getWavDurationSeconds(buf: Buffer): number | null {
  if (buf.length < 44) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }
  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    offset += 8;
    if (chunkId === 'fmt ' && chunkSize >= 16 && offset + 12 <= buf.length) {
      byteRate = buf.readUInt32LE(offset + 8);
    } else if (chunkId === 'data') {
      dataSize = Math.min(chunkSize, buf.length - offset);
      break;
    }
    offset += chunkSize + (chunkSize % 2);
  }

  if (byteRate <= 0 || dataSize <= 0) return null;
  return dataSize / byteRate;
}

function checkConsentMatch(transcript: string, lang: ConsentLangId): { matched: boolean; score: number } {
  const normalized = transcript
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip Arabic diacritics
    .replace(/[।.,!?;:"'()\-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return { matched: false, score: 0 };

  const keywords = CONSENT_KEYWORDS[lang];
  let hits = 0;
  for (const kw of keywords) {
    if (normalized.includes(kw.toLowerCase())) {
      hits += 1;
    }
  }
  const score = hits / keywords.length;
  // Require at least ~40% core keyword overlap (allows slight phonetic spelling differences in Bengali/Arabic ASR)
  return { matched: hits >= 3 && score >= 0.33, score };
}

function ensureApiKey(res: Response): boolean {
  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
    res.status(503).json({
      error: 'সার্ভারে GEMINI_API_KEY কনফিগার করা নেই। Settings > Secrets প্যানেলে API key সেট করুন।',
    });
    return false;
  }
  return true;
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const statusMatch =
    typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
      ? (err as { status: number }).status
      : 0;

  if (raw.includes('API_KEY_INVALID') || statusMatch === 400 && raw.toLowerCase().includes('api key')) {
    return { status: 400, message: 'API key সঠিক নয়। Settings > Secrets প্যানেল থেকে কী যাচাই করুন।' };
  }
  if (raw.includes('PERMISSION_DENIED') || statusMatch === 403) {
    return { status: 403, message: 'অনুমতি পাওয়া যায়নি। Settings > Secrets প্যানেলে API key পরীক্ষা করুন।' };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || statusMatch === 429) {
    return { status: 429, message: 'ব্যবহারের সীমা অতিক্রম করেছে। কিছুক্ষণ পর আবার চেষ্টা করুন বা বিলিং-সক্রিয় কী ব্যবহার করুন।' };
  }
  if (raw.includes('NOT_FOUND') || statusMatch === 404) {
    return { status: 404, message: 'নির্বাচিত এআই মডেলটি পাওয়া যায়নি।' };
  }
  return { status: 500, message: `সার্ভার ত্রুটি: ${raw.slice(0, 240)}` };
}

function requireCustomHeader(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'POST' || req.method === 'DELETE' || req.method === 'PATCH' || req.method === 'PUT') {
    if (req.headers['x-rts'] !== '1') {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
  }
  next();
}

function cleanBase64(input: unknown): string {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim();
  const commaIdx = trimmed.indexOf(',');
  const raw = commaIdx >= 0 && trimmed.startsWith('data:') ? trimmed.slice(commaIdx + 1) : trimmed;
  return raw.replace(/\s+/g, '');
}

function safeJsonParse<T>(text: string | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', express.json({ limit: '25mb' }));
  app.use('/api', requireCustomHeader);

  // List saved custom voice profiles
  app.get('/api/voices', async (_req, res) => {
    try {
      const voices = await readVoices();
      res.json(voices);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Delete a saved custom voice profile
  app.delete('/api/voices/:id', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
        res.status(400).json({ error: 'অবৈধ ভয়েস আইডি।' });
        return;
      }
      const voices = await readVoices();
      const idx = voices.findIndex((v) => v.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'এই ক্লোন কণ্ঠটি পাওয়া যায়নি।' });
        return;
      }
      voices.splice(idx, 1);
      await writeVoices(voices);
      res.json({ ok: true, id });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Create custom voice profile with real consent transcription + vocal persona analysis
  app.post('/api/clone', async (req, res) => {
    if (!ensureApiKey(res)) return;

    try {
      const body = req.body ?? {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const consentLang = (typeof body.consentLang === 'string' ? body.consentLang : 'bn') as ConsentLangId;
      const adultConfirmed = Boolean(body.adultConfirmed);
      const sourceB64 = cleanBase64(body.source);
      const consentB64 = cleanBase64(body.consent);

      if (!adultConfirmed) {
        res.status(400).json({ error: 'আগে প্রাপ্তবয়স্ক ও নিজের কণ্ঠের ঘোষণায় টিক দিন।' });
        return;
      }
      if (name.length < 2 || name.length > 60) {
        res.status(400).json({ error: 'কণ্ঠের নাম ২ থেকে ৬০ অক্ষরের মধ্যে দিন।' });
        return;
      }
      if (!['bn', 'ar', 'en'].includes(consentLang)) {
        res.status(400).json({ error: 'সম্মতির ভাষা সঠিক নয়।' });
        return;
      }
      if (!sourceB64 || !consentB64) {
        res.status(400).json({ error: 'নমুনা ও সম্মতির উভয় অডিও প্রদান করুন।' });
        return;
      }

      const sourceBuf = Buffer.from(sourceB64, 'base64');
      const consentBuf = Buffer.from(consentB64, 'base64');

      if (sourceBuf.length < 44 || sourceBuf.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'নমুনা অডিও ফাইলের আকার সঠিক নয় (সর্বোচ্চ ১০ MB)।' });
        return;
      }
      if (consentBuf.length < 44 || consentBuf.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'সম্মতি অডিও ফাইলের আকার সঠিক নয় (সর্বোচ্চ ১০ MB)।' });
        return;
      }

      const sampleDuration = getWavDurationSeconds(sourceBuf);
      if (sampleDuration === null) {
        res.status(400).json({ error: 'নমুনা অডিওটি বৈধ WAV ফরম্যাটে হতে হবে।' });
        return;
      }
      if (sampleDuration < 9.5 || sampleDuration > 31.5) {
        res.status(400).json({
          error: `নমুনা অডিও ১০–৩০ সেকেন্ডের হতে হবে (পাওয়া গেছে ${sampleDuration.toFixed(1)} সেকেন্ড)।`,
        });
        return;
      }

      const consentDuration = getWavDurationSeconds(consentBuf);
      if (consentDuration === null || consentDuration < 1.5 || consentDuration > 60) {
        res.status(400).json({ error: 'সম্মতির অডিওটি পরিষ্কারভাবে রেকর্ড করে আবার দিন।' });
        return;
      }

      // Step 1: Transcribe consent audio using Gemini 3.5 Transcribe
      const consentTx = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: consentB64,
            mime_type: 'audio/wav',
          },
          {
            type: 'text',
            text: `Transcribe the spoken consent statement verbatim in ${
              consentLang === 'bn' ? 'Bengali' : consentLang === 'ar' ? 'Arabic' : 'English'
            }. Return only the transcription.`,
          },
        ],
        store: false,
      });

      const transcript = (consentTx.output_text ?? '').trim();
      const consentCheck = checkConsentMatch(transcript, consentLang);
      if (!consentCheck.matched) {
        res.status(400).json({
          error:
            'সম্মতির অডিওতে নির্ধারিত বাক্যটি স্পষ্টভাবে পাওয়া যায়নি। অনুগ্রহ করে একই মাইকে নির্ধারিত বাক্যটি হুবহু পড়ে আবার চেষ্টা করুন।',
          transcript,
        });
        return;
      }

      // Step 2: Analyze vocal profile from the 10–30s sample to build a reusable Voice Design persona
      const profileInteraction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'audio',
            data: sourceB64,
            mime_type: 'audio/wav',
          },
          {
            type: 'text',
            text:
              'Analyze this speaker voice sample for text-to-speech voice design. Do not transcribe the speech. ' +
              'Describe the speaker timbre, pitch register (deep/baritone/tenor/alto/soprano/youthful), warmth, cadence, ' +
              'speaking pace, clarity, resonance, and emotional tone. Select the single closest base voice from: ' +
              'Puck (warm clear male), Charon (deep resonant male), Fenrir (strong confident male), ' +
              'Kore (natural expressive female), Zephyr (bright light female), Leda (soft youthful voice).',
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              baseVoice: {
                type: 'string',
                enum: ['Puck', 'Charon', 'Fenrir', 'Kore', 'Zephyr', 'Leda'],
              },
              personaStyle: {
                type: 'string',
                description:
                  'Concise English voice-design style instruction (max 45 words) describing timbre, pitch, pace, warmth, and articulation so TTS matches this vocal character.',
              },
              summaryBn: {
                type: 'string',
                description: 'Natural 1-sentence Bengali summary of the voice tone, depth, and pace.',
              },
              genderLabelBn: {
                type: 'string',
                description: 'Short Bengali voice category such as পুরুষ কণ্ঠ, মহিলা কণ্ঠ, or তারুণ্যময় কণ্ঠ.',
              },
            },
            required: ['baseVoice', 'personaStyle', 'summaryBn', 'genderLabelBn'],
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const parsed = safeJsonParse<{
        baseVoice?: string;
        personaStyle?: string;
        summaryBn?: string;
        genderLabelBn?: string;
      }>(profileInteraction.output_text, {});

      const baseVoice: BaseVoiceId =
        parsed.baseVoice && VALID_BASE_VOICES.has(parsed.baseVoice as BaseVoiceId)
          ? (parsed.baseVoice as BaseVoiceId)
          : 'Puck';

      const newVoice: StoredVoice = {
        id: `rts_${crypto.randomBytes(6).toString('hex')}`,
        name,
        baseVoice,
        personaStyle: (parsed.personaStyle || 'Natural, clear, well-paced narrator voice').slice(0, 260),
        summaryBn: (parsed.summaryBn || 'স্বাভাবিক ও স্পষ্ট উচ্চারণের কণ্ঠ।').slice(0, 180),
        genderLabelBn: (parsed.genderLabelBn || 'কাস্টম কণ্ঠ').slice(0, 40),
        consentLang,
        consentVerified: true,
        sampleSeconds: Math.round(sampleDuration * 10) / 10,
        createdAt: new Date().toISOString(),
      };

      const existing = await readVoices();
      existing.unshift(newVoice);
      await writeVoices(existing.slice(0, 50));

      res.status(201).json(newVoice);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Text-to-Speech endpoint returning real audio/wav bytes
  app.post('/api/speak', async (req, res) => {
    if (!ensureApiKey(res)) return;

    try {
      const body = req.body ?? {};
      const voiceParam = typeof body.voice === 'string' ? body.voice.trim() : 'Puck';
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      const langId = typeof body.lang === 'string' && body.lang in VALID_LANG_MODES ? body.lang : 'bn';
      const toneId = typeof body.tone === 'string' && body.tone in VALID_TONES ? body.tone : '';
      const customExtraStyle = typeof body.style === 'string' ? body.style.trim().slice(0, 200) : '';

      if (!text) {
        res.status(400).json({ error: 'ভয়েস ওভার তৈরি করতে কিছু লেখা লিখুন।' });
        return;
      }
      if (text.length > 4900) {
        res.status(400).json({ error: 'একবারে সর্বোচ্চ ৪৯০০ অক্ষর দেওয়া যাবে।' });
        return;
      }

      const langMeta = VALID_LANG_MODES[langId];
      let targetBaseVoice: BaseVoiceId = 'Puck';
      let personaStyle = '';
      let useFlagshipTts = langMeta.islamic || Boolean(langMeta.mixed);

      if (VALID_BASE_VOICES.has(voiceParam as BaseVoiceId)) {
        targetBaseVoice = voiceParam as BaseVoiceId;
      } else {
        const voices = await readVoices();
        const custom = voices.find((v) => v.id === voiceParam);
        if (!custom) {
          res.status(404).json({ error: 'নির্বাচিত কণ্ঠটি পাওয়া যায়নি।' });
          return;
        }
        targetBaseVoice = custom.baseVoice;
        personaStyle = custom.personaStyle;
        useFlagshipTts = true;
      }

      const styleParts = [
        personaStyle,
        VALID_TONES[toneId],
        langMeta.islamic ? 'solemn, dignified, respectful Islamic sermon delivery with measured pauses' : '',
        langMeta.mixed
          ? 'seamless multilingual bayan transitioning naturally between Bengali, Arabic, Urdu, and English with authentic pronunciation'
          : `natural pronunciation in ${langMeta.name}`,
        !personaStyle && !VALID_TONES[toneId] ? customExtraStyle : '',
      ].filter(Boolean);

      const combinedStyle = styleParts.join(', ');

      // Unary TTS returns a complete RIFF WAV (audio/wav, 24kHz, mono, 16-bit)
      const interaction = useFlagshipTts
        ? await audioAi.interactions.create({
            model: 'gemini-3.8-flash-tts',
            input: [
              {
                type: 'text',
                text,
                annotations: [
                  {
                    type: 'speech_metadata',
                    speaker: 'Narrator',
                    style: combinedStyle || 'Clear, natural narration',
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: {
                speakers: [
                  {
                    speaker: 'Narrator',
                    voice: targetBaseVoice,
                  },
                ],
              },
            },
            store: false,
          })
        : await audioAi.interactions.create({
            model: 'gemini-3.8-flash-lite-tts',
            input: [
              {
                type: 'text',
                text,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: combinedStyle || 'Clear, natural narration',
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [
                {
                  language: langMeta.bcp47,
                  voice: targetBaseVoice,
                },
              ],
            },
            store: false,
          });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'কণ্ঠ তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।' });
        return;
      }

      const wavBuffer = Buffer.from(audio.data, 'base64');
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Length', String(wavBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.send(wavBuffer);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Speech-to-Text endpoint using Gemini 3.5 Transcribe
  app.post('/api/transcribe', async (req, res) => {
    if (!ensureApiKey(res)) return;

    try {
      const body = req.body ?? {};
      const audioB64 = cleanBase64(body.audio);
      const rawMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'audio/wav';
      const mimeType = ALLOWED_AUDIO_MIMES.has(rawMime) ? rawMime : 'audio/wav';

      if (!audioB64) {
        res.status(400).json({ error: 'অনুগ্রহ করে অডিও রেকর্ড করুন অথবা ফাইল নির্বাচন করুন।' });
        return;
      }

      const buf = Buffer.from(audioB64, 'base64');
      if (buf.length < 44 || buf.length > 18 * 1024 * 1024) {
        res.status(400).json({ error: 'অডিও ফাইলের আকার সঠিক নয় (সর্বোচ্চ ১৮ MB)।' });
        return;
      }

      if (mimeType === 'audio/wav' || mimeType === 'audio/x-wav') {
        const sec = getWavDurationSeconds(buf);
        if (sec !== null && sec > 305) {
          res.status(400).json({ error: 'একবারে সর্বোচ্চ ৫ মিনিটের অডিও রূপান্তর করা যাবে।' });
          return;
        }
      }

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: audioB64,
            mime_type: mimeType,
          },
          {
            type: 'text',
            text:
              'Transcribe this audio accurately in its original spoken language(s), supporting Bengali, Arabic, Urdu, English, and mixed Islamic lecture/bayan speech. ' +
              'Add natural punctuation and keep Arabic/Urdu terms accurately written. Return only the transcribed text.',
          },
        ],
        store: false,
      });

      const text = (interaction.output_text ?? '').trim();
      if (!text) {
        res.status(422).json({ error: 'অডিও থেকে কোনো স্পষ্ট কথা শনাক্ত করা যায়নি।' });
        return;
      }

      res.json({ text });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Multilingual Spell Check & Proofreading using Gemini Helium
  app.post('/api/spell', async (req, res) => {
    if (!ensureApiKey(res)) return;

    try {
      const body = req.body ?? {};
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      const langId = typeof body.lang === 'string' && body.lang in VALID_LANG_MODES ? body.lang : 'bn';
      const langMeta = VALID_LANG_MODES[langId];

      if (!text) {
        res.status(400).json({ error: 'বানান যাচাইয়ের জন্য আগে কিছু লেখা লিখুন।' });
        return;
      }
      if (text.length > 4900) {
        res.status(400).json({ error: 'একবারে সর্বোচ্চ ৪৯০০ অক্ষর যাচাই করা যাবে।' });
        return;
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are an expert proofreader for standard Bengali, Arabic, Urdu, English, and mixed Islamic sermon (bayan) scripts. ' +
          'Fix spelling, punctuation, spacing, and obvious grammar errors while preserving the author’s meaning, tone, honorifics, and language choice. ' +
          'Do not translate or rewrite unnecessarily.',
        input: `Target language mode: ${langMeta.name}\n\nCheck and correct the following text:\n${text}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              text: {
                type: 'string',
                description: 'The corrected text with spelling and punctuation fixed.',
              },
              changes: {
                type: 'array',
                items: { type: 'string' },
                description: 'Up to 6 short Bengali descriptions of key corrections made (empty array if no errors found).',
              },
              note: {
                type: 'string',
                description: 'A single brief sentence in Bengali summarizing the review result.',
              },
            },
            required: ['text', 'changes', 'note'],
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const parsed = safeJsonParse<{ text?: string; changes?: string[]; note?: string }>(
        interaction.output_text,
        { text, changes: [], note: 'বানান যাচাই সম্পন্ন হয়েছে।' }
      );

      res.json({
        text: (parsed.text ?? text).trim() || text,
        changes: Array.isArray(parsed.changes) ? parsed.changes.slice(0, 6) : [],
        note: typeof parsed.note === 'string' && parsed.note.trim() ? parsed.note.trim() : 'বানান যাচাই সম্পন্ন হয়েছে।',
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Fallback for unknown API routes
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API রুট পাওয়া যায়নি।' });
  });

  // Serve Vite dev middleware in development or built dist/ in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RTS Voice server running at http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start RTS Voice server:', err);
  process.exit(1);
});
