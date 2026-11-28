import type { GeminiVoiceName } from '../types/qa';

export interface GeminiVoiceOption {
  id: GeminiVoiceName;
  label: string;
}

export const GEMINI_VOICE_OPTIONS: GeminiVoiceOption[] = [
  { id: 'Kore', label: 'Kore（標準・聞き取りやすい）' },
  { id: 'Zephyr', label: 'Zephyr（明るく明瞭）' },
  { id: 'Charon', label: 'Charon（低め・落ち着いた声）' },
  { id: 'Puck', label: 'Puck（軽快・テンポ重視）' },
  { id: 'Fenrir', label: 'Fenrir（力強い・はっきり）' },
];

export interface GeminiSynthesizeParams {
  text: string;
  voiceName: GeminiVoiceName;
  role: 'question' | 'answer';
}

/**
 * Lightly normalize non-verbal punctuation for Gemini neural TTS while
 * preserving full Japanese kanji context so the model reads historical terms accurately.
 */
export function formatTextForGeminiSpeech(
  text: string,
  naturalCleanup = true
): string {
  const trimmed = text.trim();
  if (!naturalCleanup) return trimmed;

  return trimmed
    .replace(/＝|=/g, '・')
    .replace(/(\d+)\s*[〜～~]\s*(\d+)(年)/g, '$1年から$2$3')
    .replace(/(\d+)\s*[〜～~]\s*(\d+)/g, '$1から$2')
    .replace(/(\d+(?:\.\d+)?)\s*：\s*(?=\d)/g, '$1対')
    .replace(/\s*：\s*/g, '、')
    .replace(/\s*／\s*|\s*\/\s*/g, '、')
    .replace(/、+/g, '、')
    .trim();
}

/**
 * Call the server-side /api/tts endpoint backed by Gemini 3.8 Neural TTS
 * and return the complete WAV audio Blob.
 */
export async function synthesizeGeminiAudio(
  params: GeminiSynthesizeParams,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<Blob> {
  const res = await fetchFn('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: params.text,
      voiceName: params.voiceName,
      role: params.role,
    }),
    signal,
  });

  if (!res.ok) {
    let message = `高精度音声の生成に失敗しました (${res.status})`;
    try {
      const payload = (await res.json()) as { error?: unknown };
      if (typeof payload?.error === 'string' && payload.error.trim()) {
        message = payload.error.trim();
      }
    } catch {
      // Fallback to HTTP status message
    }
    throw new Error(message);
  }

  return res.blob();
}
