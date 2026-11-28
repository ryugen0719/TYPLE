import type { AivisSpeakerStyle } from '../types/qa';

export const DEFAULT_AIVIS_URL = 'http://127.0.0.1:10101';

interface RawAivisStyle {
  id: number;
  name: string;
}

interface RawAivisSpeaker {
  name: string;
  speaker_uuid?: string;
  styles?: RawAivisStyle[];
}

export type FetchLike = typeof fetch;

/**
 * Validate and normalize an AivisSpeech Engine base URL (http/https only).
 */
export function normalizeAivisBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('AivisSpeech Engine の URL を入力してください。');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('URL の形式が正しくありません（例: http://127.0.0.1:10101）。');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL は http:// または https:// で指定してください。');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

/**
 * Flatten VOICEVOX / AivisSpeech /speakers JSON into dropdown-ready style entries.
 */
export function parseAivisSpeakers(payload: unknown): AivisSpeakerStyle[] {
  if (!Array.isArray(payload)) {
    return [];
  }
  const results: AivisSpeakerStyle[] = [];
  for (const item of payload as RawAivisSpeaker[]) {
    if (!item || typeof item.name !== 'string' || !Array.isArray(item.styles)) {
      continue;
    }
    for (const style of item.styles) {
      if (style && typeof style.id === 'number' && typeof style.name === 'string') {
        results.push({
          id: style.id,
          speakerName: item.name,
          styleName: style.name,
          label: `${item.name}（${style.name}）`,
        });
      }
    }
  }
  return results;
}

/**
 * Apply playback speed scale cleanly to an AudioQuery JSON object.
 */
export function applySpeedToAudioQuery(
  audioQuery: Record<string, unknown>,
  rate: number
): Record<string, unknown> {
  const clampedRate = Math.max(0.5, Math.min(2.0, Number(rate.toFixed(2))));
  return {
    ...audioQuery,
    speedScale: clampedRate,
  };
}

/**
 * Fetch available speakers and styles from AivisSpeech Engine.
 */
export async function fetchAivisSpeakers(
  rawBaseUrl: string,
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal
): Promise<AivisSpeakerStyle[]> {
  const baseUrl = normalizeAivisBaseUrl(rawBaseUrl);
  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl}/speakers`, {
      method: 'GET',
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new Error(
      'AivisSpeech Engine に接続できませんでした。アプリが起動しているか、CORS許可設定（--cors_policy_mode all）をご確認ください。'
    );
  }

  if (!res.ok) {
    throw new Error(`話者一覧の取得に失敗しました（HTTP ${res.status}）。`);
  }

  const data: unknown = await res.json();
  const styles = parseAivisSpeakers(data);
  if (styles.length === 0) {
    throw new Error('利用可能な話者モデルが見つかりませんでした。');
  }
  return styles;
}

/**
 * Run the 2-step AivisSpeech Engine synthesis (/audio_query -> /synthesis)
 * and return a WAV Blob.
 */
export async function synthesizeAivisAudio(
  params: {
    baseUrl: string;
    speakerId: number;
    text: string;
    rate: number;
  },
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal
): Promise<Blob> {
  const baseUrl = normalizeAivisBaseUrl(params.baseUrl);
  const queryUrl = `${baseUrl}/audio_query?speaker=${encodeURIComponent(
    String(params.speakerId)
  )}&text=${encodeURIComponent(params.text)}`;

  let queryRes: Response;
  try {
    queryRes = await fetchImpl(queryUrl, {
      method: 'POST',
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new Error(
      'AivisSpeech Engine への接続に失敗しました。起動状態とCORS設定をご確認ください。'
    );
  }

  if (!queryRes.ok) {
    throw new Error(`音声クエリの生成に失敗しました（HTTP ${queryRes.status}）。`);
  }

  const rawQuery = (await queryRes.json()) as Record<string, unknown>;
  const adjustedQuery = applySpeedToAudioQuery(rawQuery, params.rate);

  const synthUrl = `${baseUrl}/synthesis?speaker=${encodeURIComponent(
    String(params.speakerId)
  )}`;
  let synthRes: Response;
  try {
    synthRes = await fetchImpl(synthUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'audio/wav',
      },
      body: JSON.stringify(adjustedQuery),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new Error('AivisSpeech Engine での音声合成中に接続が中断されました。');
  }

  if (!synthRes.ok) {
    throw new Error(`音声合成に失敗しました（HTTP ${synthRes.status}）。`);
  }

  return synthRes.blob();
}
