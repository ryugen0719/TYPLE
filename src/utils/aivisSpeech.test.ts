import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySpeedToAudioQuery,
  fetchAivisSpeakers,
  normalizeAivisBaseUrl,
  parseAivisSpeakers,
  synthesizeAivisAudio,
} from './aivisSpeech';

test('normalizeAivisBaseUrl validates schemes and strips trailing slashes', () => {
  assert.equal(
    normalizeAivisBaseUrl('http://127.0.0.1:10101///'),
    'http://127.0.0.1:10101'
  );
  assert.equal(
    normalizeAivisBaseUrl(' https://tts.example.com/engine/ '),
    'https://tts.example.com/engine'
  );
  assert.throws(() => normalizeAivisBaseUrl(''), /URL を入力/);
  assert.throws(() => normalizeAivisBaseUrl('javascript:alert(1)'), /http:\/\/ または https:\/\//);
  assert.throws(() => normalizeAivisBaseUrl('not-a-url'), /URL の形式/);
});

test('parseAivisSpeakers flattens speaker and style list cleanly', () => {
  const parsed = parseAivisSpeakers([
    {
      name: 'Anneli',
      styles: [
        { id: 888753760, name: 'ノーマル' },
        { id: 888753761, name: '通常' },
      ],
    },
    {
      name: '舞',
      styles: [{ id: 100, name: '落ち着き' }],
    },
  ]);

  assert.equal(parsed.length, 3);
  assert.deepEqual(parsed[0], {
    id: 888753760,
    speakerName: 'Anneli',
    styleName: 'ノーマル',
    label: 'Anneli（ノーマル）',
  });
  assert.equal(parsed[2].label, '舞（落ち着き）');
});

test('applySpeedToAudioQuery clamps rate and sets speedScale', () => {
  const q1 = applySpeedToAudioQuery({ pitchScale: 0, speedScale: 1 }, 1.3);
  assert.equal(q1.speedScale, 1.3);
  assert.equal(q1.pitchScale, 0);

  const qHigh = applySpeedToAudioQuery({}, 3.5);
  assert.equal(qHigh.speedScale, 2);

  const qLow = applySpeedToAudioQuery({}, 0.1);
  assert.equal(qLow.speedScale, 0.5);
});

test('fetchAivisSpeakers and synthesizeAivisAudio invoke expected endpoints', async () => {
  const calls: { url: string; method?: string; body?: string }[] = [];

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({
      url,
      method: init?.method,
      body: typeof init?.body === 'string' ? init.body : undefined,
    });

    if (url.endsWith('/speakers')) {
      return new Response(
        JSON.stringify([
          { name: 'Anneli', styles: [{ id: 888753760, name: 'ノーマル' }] },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/audio_query?')) {
      return new Response(
        JSON.stringify({ accent_phrases: [], speedScale: 1.0 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/synthesis?')) {
      return new Response(new Uint8Array([82, 73, 70, 70]), {
        status: 200,
        headers: { 'Content-Type': 'audio/wav' },
      });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;

  const speakers = await fetchAivisSpeakers('http://127.0.0.1:10101/', mockFetch);
  assert.equal(speakers.length, 1);
  assert.equal(speakers[0].id, 888753760);

  const blob = await synthesizeAivisAudio(
    {
      baseUrl: 'http://127.0.0.1:10101',
      speakerId: 888753760,
      text: '主権国家体制',
      rate: 1.2,
    },
    mockFetch
  );
  assert.equal(blob.size, 4);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, 'http://127.0.0.1:10101/speakers');
  assert.ok(calls[1].url.includes('/audio_query?speaker=888753760&text='));
  assert.equal(calls[1].method, 'POST');
  assert.equal(calls[2].url, 'http://127.0.0.1:10101/synthesis?speaker=888753760');
  assert.equal(JSON.parse(calls[2].body ?? '{}').speedScale, 1.2);
});
