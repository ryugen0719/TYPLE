import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const MAX_TEXT_LENGTH = 600;
const MAX_CACHE_ENTRIES = 120;

const ALLOWED_VOICES = new Set(['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir']);
const ALLOWED_ROLES = new Set(['question', 'answer']);

const wavCache = new Map<string, Buffer>();

let genaiClient: GoogleGenAI | null = null;
function getGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!genaiClient) {
    genaiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return genaiClient;
}

function getStylePrompt(role: string): string {
  if (role === 'answer') {
    return 'Clear, calm, articulate Japanese narrator announcing a historical term or answer accurately with standard Japanese pitch accent and crisp pronunciation.';
  }
  return 'Clear, natural, articulate Japanese educational narrator reading a modern history quiz question at a steady, easy-to-hear pace with accurate pronunciation of historical terms and proper nouns.';
}

function cacheSet(key: string, value: Buffer): void {
  if (wavCache.has(key)) {
    wavCache.delete(key);
  } else if (wavCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = wavCache.keys().next().value;
    if (oldestKey !== undefined) {
      wavCache.delete(oldestKey);
    }
  }
  wavCache.set(key, value);
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const upper = rawMessage.toUpperCase();

  if (
    upper.includes('API_KEY_INVALID') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('403') ||
    upper.includes('UNAUTHENTICATED')
  ) {
    return {
      status: 403,
      message:
        'Gemini APIキーが有効ではありません。Settings > Secrets パネルで API キー設定を確認してください。',
    };
  }

  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429')) {
    return {
      status: 429,
      message:
        '音声生成のリクエスト上限に達しました。少し待ってから再度お試しいただくか、設定から別エンジンへ切り替えてください。',
    };
  }

  if (upper.includes('NOT_FOUND') || upper.includes('404')) {
    return {
      status: 502,
      message: '音声合成モデルに接続できませんでした。時間をおいて再度お試しください。',
    };
  }

  return {
    status: 502,
    message: '高精度音声の生成中にエラーが発生しました。少し待ってから再度お試しください。',
  };
}

async function synthesizeWithRetry(
  ai: GoogleGenAI,
  text: string,
  voiceName: string,
  role: string
): Promise<Buffer> {
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await ai.models.generateContent({
        model: TTS_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: {
                  style: getStylePrompt(role),
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const audioPart = parts.find((p) => p.inlineData?.data);
      const base64Audio = audioPart?.inlineData?.data;
      if (!base64Audio) {
        throw new Error('Empty audio payload returned from TTS model');
      }
      return Buffer.from(base64Audio, 'base64');
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err ?? '');
      console.error('[api/tts] attempt', attempt + 1, 'failed:', msg.slice(0, 400));
      const upper = msg.toUpperCase();
      const isClientError =
        upper.includes('400') ||
        upper.includes('403') ||
        upper.includes('404') ||
        upper.includes('429') ||
        upper.includes('API_KEY_INVALID') ||
        upper.includes('PERMISSION_DENIED') ||
        upper.includes('RESOURCE_EXHAUSTED');
      if (isClientError || attempt === 1) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/tts/status', (_req, res) => {
    const key = process.env.GEMINI_API_KEY?.trim() ?? '';
    res.json({
      available: Boolean(key) && key !== 'MY_GEMINI_API_KEY',
      model: TTS_MODEL,
      voices: Array.from(ALLOWED_VOICES),
    });
  });

  app.post('/api/tts', async (req, res) => {
    const ai = getGenAI();
    if (!ai) {
      res.status(503).json({
        error:
          'サーバーに GEMINI_API_KEY が設定されていないため、高精度AI音声を利用できません。Settings > Secrets パネルを確認してください。',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    const rawText = typeof body?.text === 'string' ? body.text.trim() : '';
    const rawVoice =
      typeof body?.voiceName === 'string' ? body.voiceName.trim() : 'Kore';
    const rawRole =
      typeof body?.role === 'string' ? body.role.trim() : 'question';

    if (!rawText) {
      res.status(400).json({ error: '読み上げるテキストを指定してください。' });
      return;
    }
    if (rawText.length > MAX_TEXT_LENGTH) {
      res.status(400).json({
        error: `読み上げテキストは ${MAX_TEXT_LENGTH} 文字以内にしてください。`,
      });
      return;
    }

    const voiceName = ALLOWED_VOICES.has(rawVoice) ? rawVoice : 'Kore';
    const role = ALLOWED_ROLES.has(rawRole) ? rawRole : 'question';
    const cacheKey = `${voiceName}|${role}|${rawText}`;

    const cached = wavCache.get(cacheKey);
    if (cached) {
      // Refresh LRU position
      cacheSet(cacheKey, cached);
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(cached);
      return;
    }

    try {
      const wavBuffer = await synthesizeWithRetry(ai, rawText, voiceName, role);
      cacheSet(cacheKey, wavBuffer);
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(wavBuffer);
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
