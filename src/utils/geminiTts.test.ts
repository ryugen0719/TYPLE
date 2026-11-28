import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatTextForGeminiSpeech,
  GEMINI_VOICE_OPTIONS,
  synthesizeGeminiAudio,
} from './geminiTts';

test('GEMINI_VOICE_OPTIONS includes documented prebuilt voices', () => {
  const ids = GEMINI_VOICE_OPTIONS.map((v) => v.id);
  assert.deepEqual(ids, ['Kore', 'Zephyr', 'Charon', 'Puck', 'Fenrir']);
});

test('formatTextForGeminiSpeech normalizes ratios and year ranges while preserving kanji context', () => {
  assert.equal(
    formatTextForGeminiSpeech('1927〜28年、イブン=サウード'),
    '1927年から28年、イブン・サウード'
  );
  assert.equal(
    formatTextForGeminiSpeech('5 ： 5 ： 3 ： 1.67 ： 1.67'),
    '5対5対3対1.67対1.67'
  );
  assert.equal(
    formatTextForGeminiSpeech('山東省の青島（膠州湾）'),
    '山東省の青島（膠州湾）'
  );
  assert.equal(
    formatTextForGeminiSpeech('イブン=サウード', false),
    'イブン=サウード'
  );
});

test('synthesizeGeminiAudio posts to /api/tts and handles WAV and JSON errors', async () => {
  let capturedUrl = '';
  let capturedBody = '';

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedBody = String(init?.body ?? '');
    return new Response(new Uint8Array([82, 73, 70, 70]), {
      status: 200,
      headers: { 'Content-Type': 'audio/wav' },
    });
  }) as typeof fetch;

  const blob = await synthesizeGeminiAudio(
    { text: '主権国家体制', voiceName: 'Kore', role: 'answer' },
    mockFetch
  );
  assert.equal(capturedUrl, '/api/tts');
  assert.deepEqual(JSON.parse(capturedBody), {
    text: '主権国家体制',
    voiceName: 'Kore',
    role: 'answer',
  });
  assert.equal(blob.size, 4);

  const errorFetch = (async () =>
    new Response(JSON.stringify({ error: 'APIキーを確認してください' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

  await assert.rejects(
    () =>
      synthesizeGeminiAudio(
        { text: 'テスト', voiceName: 'Kore', role: 'question' },
        errorFetch
      ),
    /APIキーを確認してください/
  );
});
