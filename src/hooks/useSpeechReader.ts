import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AivisSpeakerStyle,
  AudioSettings,
  PlaybackPhase,
  QaCard,
} from '../types/qa';
import { formatTextForSpeech } from '../utils/tsvParser';
import { getNextCardIndex } from '../utils/studyEngine';
import {
  fetchAivisSpeakers,
  synthesizeAivisAudio,
} from '../utils/aivisSpeech';
import {
  formatTextForGeminiSpeech,
  synthesizeGeminiAudio,
} from '../utils/geminiTts';

export interface VoiceOption {
  voiceURI: string;
  name: string;
  lang: string;
}

export type AivisConnectionStatus = 'idle' | 'connecting' | 'connected' | 'error';

interface UseSpeechReaderParams {
  cards: QaCard[];
  currentIndex: number;
  settings: AudioSettings;
  onSelectIndex: (index: number) => void;
  onRevealAnswer: (revealed: boolean) => void;
  onAutoSelectAivisSpeaker?: (speakerId: number) => void;
}

export interface SpeechReaderState {
  isPlaying: boolean;
  isPaused: boolean;
  isSynthesizing: boolean;
  phase: PlaybackPhase;
  pauseProgress: number; // 0..1 during thinking/next pause
  pauseRemainingSec: number;
  voices: VoiceOption[];
  speechSupported: boolean;
  activeSpeechCardId: string | null;
  ttsError: string | null;
  clearTtsError: () => void;
  aivisSpeakers: AivisSpeakerStyle[];
  aivisStatus: AivisConnectionStatus;
  aivisError: string | null;
  connectAivis: (urlOverride?: string) => Promise<void>;
  startContinuous: (startIndex?: number) => void;
  togglePause: () => void;
  stop: () => void;
  speakQuestion: (card: QaCard) => void;
  speakAnswer: (card: QaCard) => void;
  speakPairOnce: (card: QaCard) => void;
}

const MAX_AUDIO_CACHE_ENTRIES = 60;

function estimateFallbackDurationMs(text: string, rate: number): number {
  const chars = Math.max(4, text.length);
  const baseMs = (chars / 5.8) * 1000;
  return Math.max(900, Math.min(9000, Math.round(baseMs / Math.max(0.6, rate))));
}

function scoreJapaneseVoice(voice: SpeechSynthesisVoice): number {
  const name = voice.name.toLowerCase();
  let score = 0;
  if (voice.lang.toLowerCase() === 'ja-jp') score += 50;
  else if (voice.lang.toLowerCase().startsWith('ja')) score += 30;
  if (name.includes('google')) score += 20;
  if (name.includes('nanami') || name.includes('kyoko') || name.includes('o-ren')) score += 18;
  if (name.includes('natural') || name.includes('enhanced') || name.includes('premium')) score += 15;
  if (voice.localService) score += 5;
  return score;
}

function setPreservesPitch(audio: HTMLAudioElement): void {
  const extended = audio as HTMLAudioElement & {
    preservesPitch?: boolean;
    mozPreservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  if ('preservesPitch' in extended) extended.preservesPitch = true;
  if ('mozPreservesPitch' in extended) extended.mozPreservesPitch = true;
  if ('webkitPreservesPitch' in extended) extended.webkitPreservesPitch = true;
}

export function useSpeechReader({
  cards,
  currentIndex,
  settings,
  onSelectIndex,
  onRevealAnswer,
  onAutoSelectAivisSpeaker,
}: UseSpeechReaderParams): SpeechReaderState {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [phase, setPhase] = useState<PlaybackPhase>('idle');
  const [pauseProgress, setPauseProgress] = useState(0);
  const [pauseRemainingSec, setPauseRemainingSec] = useState(0);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [activeSpeechCardId, setActiveSpeechCardId] = useState<string | null>(null);
  const [ttsError, setTtsError] = useState<string | null>(null);

  const [aivisSpeakers, setAivisSpeakers] = useState<AivisSpeakerStyle[]>([]);
  const [aivisStatus, setAivisStatus] = useState<AivisConnectionStatus>('idle');
  const [aivisError, setAivisError] = useState<string | null>(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined';

  // Keep latest props in refs so async playback loops always see fresh settings
  const cardsRef = useRef(cards);
  const currentIndexRef = useRef(currentIndex);
  const settingsRef = useRef(settings);
  const onSelectIndexRef = useRef(onSelectIndex);
  const onRevealAnswerRef = useRef(onRevealAnswer);
  const onAutoSelectAivisSpeakerRef = useRef(onAutoSelectAivisSpeaker);
  const voicesRawRef = useRef<SpeechSynthesisVoice[]>([]);
  const aivisSpeakersRef = useRef<AivisSpeakerStyle[]>([]);

  cardsRef.current = cards;
  currentIndexRef.current = currentIndex;
  settingsRef.current = settings;
  onSelectIndexRef.current = onSelectIndex;
  onRevealAnswerRef.current = onRevealAnswer;
  onAutoSelectAivisSpeakerRef.current = onAutoSelectAivisSpeaker;
  aivisSpeakersRef.current = aivisSpeakers;

  // Monotonic run token cancels any prior loop immediately
  const runIdRef = useRef(0);
  const pausedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const intervalRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioUrlRef = useRef<string | null>(null);
  const activeAudioEngineRef = useRef<'gemini' | 'aivis' | null>(null);
  const audioCacheRef = useRef<Map<string, Blob>>(new Map());
  const inFlightRef = useRef<Map<string, Promise<Blob>>>(new Map());

  const clearTtsError = useCallback(() => setTtsError(null), []);

  const putAudioCache = useCallback((key: string, blob: Blob) => {
    if (audioCacheRef.current.has(key)) {
      audioCacheRef.current.delete(key);
    } else if (audioCacheRef.current.size >= MAX_AUDIO_CACHE_ENTRIES) {
      const oldestKey = audioCacheRef.current.keys().next().value;
      if (oldestKey) audioCacheRef.current.delete(oldestKey);
    }
    audioCacheRef.current.set(key, blob);
  }, []);

  // Update playbackRate immediately when user adjusts speed slider during Gemini playback
  useEffect(() => {
    if (activeAudioRef.current && activeAudioEngineRef.current === 'gemini') {
      activeAudioRef.current.playbackRate = Math.max(0.5, Math.min(2.0, settings.rate));
    }
  }, [settings.rate]);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const stopActiveAudio = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current.src = '';
      } catch {
        // Ignore media teardown errors
      }
      activeAudioRef.current = null;
      activeAudioEngineRef.current = null;
    }
    if (activeAudioUrlRef.current) {
      URL.revokeObjectURL(activeAudioUrlRef.current);
      activeAudioUrlRef.current = null;
    }
    setIsSynthesizing(false);
  }, []);

  const cancelSpeechEngine = useCallback(() => {
    stopActiveAudio();
    if (speechSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel errors when idle
      }
    }
  }, [speechSupported, stopActiveAudio]);

  // Load browser Japanese voices cleanly
  useEffect(() => {
    if (!speechSupported) return;

    const loadVoices = () => {
      const all = window.speechSynthesis.getVoices();
      const jaVoices = all
        .filter((v) => v.lang.toLowerCase().startsWith('ja'))
        .sort((a, b) => scoreJapaneseVoice(b) - scoreJapaneseVoice(a));

      voicesRawRef.current = jaVoices;
      setVoices(
        jaVoices.map((v) => ({
          voiceURI: v.voiceURI,
          name: v.name,
          lang: v.lang,
        }))
      );
    };

    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [speechSupported]);

  const connectAivis = useCallback(async (urlOverride?: string) => {
    const targetUrl = urlOverride ?? settingsRef.current.aivisUrl;
    setAivisStatus('connecting');
    setAivisError(null);
    try {
      const speakers = await fetchAivisSpeakers(targetUrl);
      setAivisSpeakers(speakers);
      setAivisStatus('connected');

      const curId = settingsRef.current.aivisSpeakerId;
      const exists = curId !== null && speakers.some((s) => s.id === curId);
      if (!exists && speakers.length > 0) {
        onAutoSelectAivisSpeakerRef.current?.(speakers[0].id);
      }
    } catch (err) {
      setAivisSpeakers([]);
      setAivisStatus('error');
      setAivisError(
        err instanceof Error
          ? err.message
          : 'AivisSpeech Engine への接続に失敗しました。'
      );
    }
  }, []);

  // Auto-connect once when switching engine to AivisSpeech
  useEffect(() => {
    if (settings.engine === 'aivis' && aivisStatus === 'idle') {
      void connectAivis(settings.aivisUrl);
    }
  }, [aivisStatus, connectAivis, settings.aivisUrl, settings.engine]);

  const stop = useCallback(() => {
    runIdRef.current += 1;
    pausedRef.current = false;
    clearTimers();
    cancelSpeechEngine();
    setIsPlaying(false);
    setIsPaused(false);
    setIsSynthesizing(false);
    setPhase('idle');
    setPauseProgress(0);
    setPauseRemainingSec(0);
    setActiveSpeechCardId(null);
  }, [cancelSpeechEngine, clearTimers]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      clearTimers();
      cancelSpeechEngine();
    };
  }, [cancelSpeechEngine, clearTimers]);

  /**
   * Wait while paused without tearing down the active playback run.
   */
  const waitIfPaused = useCallback((runId: number): Promise<boolean> => {
    return new Promise((resolve) => {
      if (runIdRef.current !== runId) {
        resolve(false);
        return;
      }
      if (!pausedRef.current) {
        resolve(true);
        return;
      }
      const check = window.setInterval(() => {
        if (runIdRef.current !== runId) {
          window.clearInterval(check);
          resolve(false);
        } else if (!pausedRef.current) {
          window.clearInterval(check);
          resolve(true);
        }
      }, 80);
    });
  }, []);

  /**
   * Fetch or reuse a cached Gemini neural TTS WAV Blob.
   * Deduplicates concurrent requests so prefetching and playback share one API call.
   */
  const fetchGeminiBlob = useCallback(
    async (
      rawText: string,
      role: 'question' | 'answer',
      signal?: AbortSignal
    ): Promise<Blob> => {
      const cfg = settingsRef.current;
      const text = formatTextForGeminiSpeech(rawText, cfg.naturalSpeechCleanup);
      const cacheKey = `gemini|${cfg.geminiVoice}|${role}|${text}`;

      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) {
        putAudioCache(cacheKey, cached);
        return cached;
      }

      const existingPromise = inFlightRef.current.get(cacheKey);
      if (existingPromise) {
        return existingPromise;
      }

      const promise = synthesizeGeminiAudio(
        {
          text,
          voiceName: cfg.geminiVoice,
          role,
        },
        fetch,
        signal
      )
        .then((blob) => {
          putAudioCache(cacheKey, blob);
          return blob;
        })
        .finally(() => {
          inFlightRef.current.delete(cacheKey);
        });

      inFlightRef.current.set(cacheKey, promise);
      return promise;
    },
    [putAudioCache]
  );

  /**
   * Warm the Gemini audio cache in the background for the upcoming clip
   * so card transitions and Q->A playback feel instantaneous.
   */
  const prefetchGeminiUtterance = useCallback(
    (rawText: string, role: 'question' | 'answer') => {
      if (settingsRef.current.engine !== 'gemini') return;
      if (!rawText.trim()) return;
      void fetchGeminiBlob(rawText, role).catch(() => {
        // Ignore background prefetch errors; active playback reports errors if needed
      });
    },
    [fetchGeminiBlob]
  );

  const playAudioBlob = useCallback(
    (
      wavBlob: Blob,
      runId: number,
      engineKind: 'gemini' | 'aivis',
      playbackRate: number
    ): Promise<boolean> => {
      return new Promise<boolean>((resolve) => {
        if (runIdRef.current !== runId) {
          resolve(false);
          return;
        }

        const objectUrl = URL.createObjectURL(wavBlob);
        const audio = new Audio(objectUrl);
        setPreservesPitch(audio);
        audio.playbackRate = Math.max(0.5, Math.min(2.0, playbackRate));
        activeAudioRef.current = audio;
        activeAudioUrlRef.current = objectUrl;
        activeAudioEngineRef.current = engineKind;

        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          if (activeAudioRef.current === audio) {
            activeAudioRef.current = null;
            activeAudioEngineRef.current = null;
          }
          if (activeAudioUrlRef.current === objectUrl) {
            URL.revokeObjectURL(objectUrl);
            activeAudioUrlRef.current = null;
          } else {
            URL.revokeObjectURL(objectUrl);
          }
          resolve(ok && runIdRef.current === runId);
        };

        audio.onended = () => finish(true);
        audio.onerror = () => {
          if (runIdRef.current === runId) {
            const msg = '合成音声の再生に失敗しました。';
            if (engineKind === 'aivis') setAivisError(msg);
            else setTtsError(msg);
          }
          finish(false);
        };

        audio.play().catch(() => {
          if (runIdRef.current === runId) {
            const msg =
              'ブラウザの自動再生制限により音声を再生できませんでした。画面をクリックしてから再生してください。';
            if (engineKind === 'aivis') setAivisError(msg);
            else setTtsError(msg);
          }
          finish(false);
        });
      });
    },
    []
  );

  const speakWithGemini = useCallback(
    async (
      rawText: string,
      role: 'question' | 'answer',
      runId: number
    ): Promise<boolean> => {
      const cfg = settingsRef.current;
      const text = formatTextForGeminiSpeech(rawText, cfg.naturalSpeechCleanup);
      const cacheKey = `gemini|${cfg.geminiVoice}|${role}|${text}`;
      const isCached = audioCacheRef.current.has(cacheKey);

      setTtsError(null);
      if (!isCached) {
        setIsSynthesizing(true);
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      let wavBlob: Blob;
      try {
        wavBlob = await fetchGeminiBlob(rawText, role, controller.signal);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return false;
        }
        if (runIdRef.current !== runId) return false;
        setTtsError(
          err instanceof Error
            ? err.message
            : '高精度AI音声の生成に失敗しました。'
        );
        return false;
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        if (runIdRef.current === runId) {
          setIsSynthesizing(false);
        }
      }

      if (runIdRef.current !== runId) return false;
      if (!(await waitIfPaused(runId))) return false;

      return playAudioBlob(wavBlob, runId, 'gemini', settingsRef.current.rate);
    },
    [fetchGeminiBlob, playAudioBlob, waitIfPaused]
  );

  const speakWithAivis = useCallback(
    async (text: string, runId: number): Promise<boolean> => {
      const cfg = settingsRef.current;
      let speakerId = cfg.aivisSpeakerId;

      if (speakerId === null) {
        const firstSpeaker = aivisSpeakersRef.current[0];
        if (firstSpeaker) {
          speakerId = firstSpeaker.id;
          onAutoSelectAivisSpeakerRef.current?.(speakerId);
        } else {
          try {
            const loaded = await fetchAivisSpeakers(cfg.aivisUrl);
            if (runIdRef.current !== runId) return false;
            setAivisSpeakers(loaded);
            setAivisStatus('connected');
            setAivisError(null);
            speakerId = loaded[0].id;
            onAutoSelectAivisSpeakerRef.current?.(speakerId);
          } catch (err) {
            if (runIdRef.current !== runId) return false;
            setAivisStatus('error');
            setAivisError(
              err instanceof Error
                ? err.message
                : 'AivisSpeech Engine に接続できませんでした。'
            );
            return false;
          }
        }
      }

      const cacheKey = `aivis|${cfg.aivisUrl}|${speakerId}|${cfg.rate.toFixed(2)}|${text}`;
      let wavBlob = audioCacheRef.current.get(cacheKey);

      if (!wavBlob) {
        setIsSynthesizing(true);
        const controller = new AbortController();
        abortControllerRef.current = controller;
        try {
          wavBlob = await synthesizeAivisAudio(
            {
              baseUrl: cfg.aivisUrl,
              speakerId,
              text,
              rate: cfg.rate,
            },
            fetch,
            controller.signal
          );
          if (runIdRef.current !== runId) return false;
          setAivisStatus('connected');
          setAivisError(null);
          putAudioCache(cacheKey, wavBlob);
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return false;
          }
          if (runIdRef.current !== runId) return false;
          setAivisStatus('error');
          setAivisError(
            err instanceof Error
              ? err.message
              : 'AivisSpeech Engine での音声合成に失敗しました。'
          );
          return false;
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
          if (runIdRef.current === runId) {
            setIsSynthesizing(false);
          }
        }
      }

      if (runIdRef.current !== runId) return false;
      if (!(await waitIfPaused(runId))) return false;

      // AivisSpeech already bakes speedScale into the synthesized WAV
      return playAudioBlob(wavBlob, runId, 'aivis', 1.0);
    },
    [playAudioBlob, putAudioCache, waitIfPaused]
  );

  /**
   * Speak one utterance via the active engine (Gemini Neural TTS, AivisSpeech, or Browser Web Speech API).
   */
  const speakUtterance = useCallback(
    (
      rawText: string,
      role: 'question' | 'answer',
      runId: number
    ): Promise<boolean> => {
      const cfg = settingsRef.current;

      if (cfg.engine === 'gemini') {
        return speakWithGemini(rawText, role, runId);
      }

      const text = formatTextForSpeech(rawText, cfg.naturalSpeechCleanup);

      if (cfg.engine === 'aivis') {
        return speakWithAivis(text, runId);
      }

      return new Promise((resolve) => {
        if (runIdRef.current !== runId) {
          resolve(false);
          return;
        }

        const fallbackMs = estimateFallbackDurationMs(text, cfg.rate);

        const finish = (ok: boolean) => {
          clearTimers();
          resolve(ok && runIdRef.current === runId);
        };

        const runFallbackTimer = () => {
          let elapsed = 0;
          const stepMs = 50;
          intervalRef.current = window.setInterval(() => {
            if (runIdRef.current !== runId) {
              finish(false);
              return;
            }
            if (!pausedRef.current) {
              elapsed += stepMs;
              if (elapsed >= fallbackMs) {
                finish(true);
              }
            }
          }, stepMs);
        };

        if (!speechSupported) {
          runFallbackTimer();
          return;
        }

        try {
          cancelSpeechEngine();
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = 'ja-JP';
          utterance.rate = cfg.rate;
          utterance.pitch = 1.0;

          const jaList = voicesRawRef.current;
          const chosen =
            jaList.find((v) => v.voiceURI === cfg.voiceURI) ?? jaList[0] ?? null;
          if (chosen) {
            utterance.voice = chosen;
          }

          let settled = false;
          let started = false;

          utterance.onstart = () => {
            started = true;
          };

          utterance.onend = () => {
            if (settled) return;
            settled = true;
            finish(true);
          };

          utterance.onerror = () => {
            if (settled) return;
            settled = true;
            if (runIdRef.current !== runId) {
              finish(false);
              return;
            }
            runFallbackTimer();
          };

          window.speechSynthesis.speak(utterance);

          timerRef.current = window.setTimeout(() => {
            if (settled) return;
            if (!started && !window.speechSynthesis.speaking && !pausedRef.current) {
              settled = true;
              cancelSpeechEngine();
              runFallbackTimer();
            }
          }, 550);
        } catch {
          runFallbackTimer();
        }
      });
    },
    [
      cancelSpeechEngine,
      clearTimers,
      speakWithAivis,
      speakWithGemini,
      speechSupported,
    ]
  );

  /**
   * Timed countdown pause that respects pause/resume and updates progress smoothly.
   */
  const runCountdown = useCallback(
    (durationSec: number, runId: number): Promise<boolean> => {
      return new Promise((resolve) => {
        const totalMs = Math.max(200, Math.round(durationSec * 1000));
        let elapsed = 0;
        const tickMs = 50;

        setPauseProgress(0);
        setPauseRemainingSec(durationSec);

        intervalRef.current = window.setInterval(() => {
          if (runIdRef.current !== runId) {
            clearTimers();
            resolve(false);
            return;
          }
          if (pausedRef.current) {
            return;
          }
          elapsed += tickMs;
          const clamped = Math.min(1, elapsed / totalMs);
          setPauseProgress(clamped);
          setPauseRemainingSec(Math.max(0, (totalMs - elapsed) / 1000));

          if (elapsed >= totalMs) {
            clearTimers();
            resolve(true);
          }
        }, tickMs);
      });
    },
    [clearTimers]
  );

  const startContinuous = useCallback(
    (startIndex?: number) => {
      const deck = cardsRef.current;
      if (deck.length === 0) return;

      runIdRef.current += 1;
      const runId = runIdRef.current;
      pausedRef.current = false;
      clearTimers();
      cancelSpeechEngine();
      setTtsError(null);

      setIsPlaying(true);
      setIsPaused(false);

      const initialIndex =
        typeof startIndex === 'number'
          ? Math.max(0, Math.min(deck.length - 1, startIndex))
          : Math.max(0, Math.min(deck.length - 1, currentIndexRef.current));

      void (async () => {
        let idx = initialIndex;

        while (runIdRef.current === runId) {
          const activeDeck = cardsRef.current;
          if (activeDeck.length === 0 || idx < 0 || idx >= activeDeck.length) {
            break;
          }
          const card = activeDeck[idx];
          onSelectIndexRef.current(idx);
          setActiveSpeechCardId(card.id);

          const cfg = settingsRef.current;
          onRevealAnswerRef.current(cfg.alwaysShowAnswer);

          // Prefetch answer while question plays (or next question in question-only mode)
          if (cfg.mode !== 'question-only') {
            prefetchGeminiUtterance(card.answer, 'answer');
          } else {
            const lookaheadIdx = getNextCardIndex(idx, activeDeck.length, cfg.loop);
            if (lookaheadIdx !== null) {
              prefetchGeminiUtterance(activeDeck[lookaheadIdx].question, 'question');
            }
          }

          // 1. Read Question
          setPhase('reading-question');
          setPauseProgress(0);
          setPauseRemainingSec(0);
          const qOk = await speakUtterance(card.question, 'question', runId);
          if (!qOk) break;
          if (!(await waitIfPaused(runId))) break;

          // 2. Thinking Pause & Answer
          const modeNow = settingsRef.current.mode;
          if (modeNow === 'qa-pause') {
            setPhase('thinking-pause');
            const pOk = await runCountdown(settingsRef.current.thinkingPauseSec, runId);
            if (!pOk) break;
            if (!(await waitIfPaused(runId))) break;
          }

          // Prefetch next card's question before reading the answer
          const nextIdx = getNextCardIndex(
            idx,
            cardsRef.current.length,
            settingsRef.current.loop
          );
          if (nextIdx !== null && cardsRef.current[nextIdx]) {
            prefetchGeminiUtterance(cardsRef.current[nextIdx].question, 'question');
          }

          if (modeNow !== 'question-only') {
            onRevealAnswerRef.current(true);
            setPhase('reading-answer');
            setPauseProgress(0);
            setPauseRemainingSec(0);
            const aOk = await speakUtterance(card.answer, 'answer', runId);
            if (!aOk) break;
            if (!(await waitIfPaused(runId))) break;
          }

          // 3. Move to Next Card
          if (nextIdx === null) {
            break;
          }

          setPhase('next-pause');
          const nextPauseOk = await runCountdown(
            settingsRef.current.nextCardPauseSec,
            runId
          );
          if (!nextPauseOk) break;
          if (!(await waitIfPaused(runId))) break;

          idx = nextIdx;
        }

        if (runIdRef.current === runId) {
          setIsPlaying(false);
          setIsPaused(false);
          setIsSynthesizing(false);
          setPhase('idle');
          setPauseProgress(0);
          setPauseRemainingSec(0);
          setActiveSpeechCardId(null);
        }
      })();
    },
    [
      cancelSpeechEngine,
      clearTimers,
      prefetchGeminiUtterance,
      runCountdown,
      speakUtterance,
      waitIfPaused,
    ]
  );

  const togglePause = useCallback(() => {
    if (!isPlaying) return;
    if (pausedRef.current) {
      pausedRef.current = false;
      setIsPaused(false);
      if (activeAudioRef.current) {
        void activeAudioRef.current.play().catch(() => {});
      } else if (speechSupported) {
        try {
          window.speechSynthesis.resume();
        } catch {
          // Ignore resume errors
        }
      }
    } else {
      pausedRef.current = true;
      setIsPaused(true);
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
      } else if (speechSupported) {
        try {
          window.speechSynthesis.pause();
        } catch {
          // Ignore pause errors
        }
      }
    }
  }, [isPlaying, speechSupported]);

  const speakSingle = useCallback(
    (card: QaCard, target: 'question' | 'answer') => {
      runIdRef.current += 1;
      const runId = runIdRef.current;
      pausedRef.current = false;
      clearTimers();
      cancelSpeechEngine();
      setTtsError(null);

      setIsPlaying(false);
      setIsPaused(false);
      setPauseProgress(0);
      setPauseRemainingSec(0);
      setActiveSpeechCardId(card.id);
      setPhase(target === 'question' ? 'reading-question' : 'reading-answer');

      void (async () => {
        const text = target === 'question' ? card.question : card.answer;
        await speakUtterance(text, target, runId);
        if (runIdRef.current === runId) {
          setPhase('idle');
          setIsSynthesizing(false);
          setActiveSpeechCardId(null);
        }
      })();
    },
    [cancelSpeechEngine, clearTimers, speakUtterance]
  );

  const speakQuestion = useCallback(
    (card: QaCard) => speakSingle(card, 'question'),
    [speakSingle]
  );

  const speakAnswer = useCallback(
    (card: QaCard) => speakSingle(card, 'answer'),
    [speakSingle]
  );

  const speakPairOnce = useCallback(
    (card: QaCard) => {
      runIdRef.current += 1;
      const runId = runIdRef.current;
      pausedRef.current = false;
      clearTimers();
      cancelSpeechEngine();
      setTtsError(null);

      setIsPlaying(false);
      setIsPaused(false);
      setActiveSpeechCardId(card.id);
      prefetchGeminiUtterance(card.answer, 'answer');

      void (async () => {
        setPhase('reading-question');
        const qOk = await speakUtterance(card.question, 'question', runId);
        if (!qOk) {
          if (runIdRef.current === runId) {
            setPhase('idle');
            setIsSynthesizing(false);
            setActiveSpeechCardId(null);
          }
          return;
        }
        setPhase('thinking-pause');
        const pOk = await runCountdown(1.0, runId);
        if (!pOk) return;
        setPhase('reading-answer');
        await speakUtterance(card.answer, 'answer', runId);
        if (runIdRef.current === runId) {
          setPhase('idle');
          setIsSynthesizing(false);
          setPauseProgress(0);
          setPauseRemainingSec(0);
          setActiveSpeechCardId(null);
        }
      })();
    },
    [
      cancelSpeechEngine,
      clearTimers,
      prefetchGeminiUtterance,
      runCountdown,
      speakUtterance,
    ]
  );

  return {
    isPlaying,
    isPaused,
    isSynthesizing,
    phase,
    pauseProgress,
    pauseRemainingSec,
    voices,
    speechSupported,
    activeSpeechCardId,
    ttsError,
    clearTtsError,
    aivisSpeakers,
    aivisStatus,
    aivisError,
    connectAivis,
    startContinuous,
    togglePause,
    stop,
    speakQuestion,
    speakAnswer,
    speakPairOnce,
  };
}
