import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { TypingRank } from '../utils/typingProgress';

export interface TypingFxCanvasHandle {
  emitKeySpark: (x: number, y: number, comboTier: 0 | 1 | 2 | 3) => void;
  emitMoraPop: (x: number, y: number, comboTier: 0 | 1 | 2 | 3) => void;
  emitWordLock: (
    left: number,
    right: number,
    bottomY: number,
    isPerfect: boolean
  ) => void;
  emitComboWave: (x: number, y: number, comboTier: 0 | 1 | 2 | 3) => void;
  emitRoundCelebration: (
    centerX: number,
    centerY: number,
    rank: TypingRank,
    isNewBest: boolean
  ) => void;
}

interface LightNeedle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  length: number;
  width: number;
  life: number;
  maxLife: number;
  color: string;
  drag: number;
  gravity: number;
}

interface AmbientGlow {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  colorRgb: string;
  peakAlpha: number;
}

interface SweepBeam {
  active: boolean;
  x1: number;
  x2: number;
  y: number;
  life: number;
  maxLife: number;
  colorRgb: string;
  thickness: number;
}

interface CelebrationTile {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  angle: number;
  vAngle: number;
  tilt: number;
  vTilt: number;
  life: number;
  maxLife: number;
  color: string;
  drag: number;
  gravity: number;
  shape: 'rect' | 'diamond' | 'circle';
}

const MAX_NEEDLES = 128;
const MAX_GLOWS = 16;
const MAX_BEAMS = 10;
const MAX_TILES = 72;

const LIGHT_TIER_COLORS: Record<0 | 1 | 2 | 3, { hex: string[]; rgb: string }> = {
  0: { hex: ['#245BDB', '#4B7BF5'], rgb: '36, 91, 219' },
  1: { hex: ['#245BDB', '#5B87F5', '#96D62A'], rgb: '36, 91, 219' },
  2: { hex: ['#7CC41B', '#96D62A', '#C7F36B'], rgb: '124, 196, 27' },
  3: { hex: ['#FF885E', '#E86335', '#C7F36B'], rgb: '255, 136, 94' },
};

const DARK_TIER_COLORS: Record<0 | 1 | 2 | 3, { hex: string[]; rgb: string }> = {
  0: { hex: ['#5B87F5', '#8AB0F8'], rgb: '91, 135, 245' },
  1: { hex: ['#5B87F5', '#C7F36B', '#8AB0F8'], rgb: '91, 135, 245' },
  2: { hex: ['#C7F36B', '#D8F896', '#9BE03B'], rgb: '199, 243, 107' },
  3: { hex: ['#FF885E', '#FFA685', '#C7F36B'], rgb: '255, 136, 94' },
};

function isDarkModeActive(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('dark')
  );
}

function getTierColors(tier: 0 | 1 | 2 | 3) {
  return isDarkModeActive() ? DARK_TIER_COLORS[tier] : LIGHT_TIER_COLORS[tier];
}

function createNeedlePool(): LightNeedle[] {
  return Array.from({ length: MAX_NEEDLES }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    length: 8,
    width: 1.2,
    life: 0,
    maxLife: 0.24,
    color: '#2563eb',
    drag: 0.88,
    gravity: 60,
  }));
}

function createGlowPool(): AmbientGlow[] {
  return Array.from({ length: MAX_GLOWS }, () => ({
    active: false,
    x: 0,
    y: 0,
    radius: 6,
    maxRadius: 36,
    life: 0,
    maxLife: 0.24,
    colorRgb: '37, 99, 235',
    peakAlpha: 0.2,
  }));
}

function createBeamPool(): SweepBeam[] {
  return Array.from({ length: MAX_BEAMS }, () => ({
    active: false,
    x1: 0,
    x2: 0,
    y: 0,
    life: 0,
    maxLife: 0.36,
    colorRgb: '16, 185, 129',
    thickness: 2,
  }));
}

function createTilePool(): CelebrationTile[] {
  return Array.from({ length: MAX_TILES }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    w: 7,
    h: 4,
    angle: 0,
    vAngle: 0,
    tilt: 0,
    vTilt: 0,
    life: 0,
    maxLife: 1.1,
    color: '#C7F36B',
    drag: 0.94,
    gravity: 280,
    shape: 'rect',
  }));
}

/**
 * Precision architectural optical feedback layer (Canvas2D, zero-GC pooled).
 * Uses velocity-aligned hairline light needles, feather-soft ambient caret halos,
 * horizontal edge light beams, and rank-calibrated geometric completion bursts.
 * Runs rAF strictly on-demand (0% CPU when idle).
 */
export const TypingFxCanvas = forwardRef<TypingFxCanvasHandle>(
  function TypingFxCanvas(_props, ref) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const needlesRef = useRef<LightNeedle[]>(createNeedlePool());
    const glowsRef = useRef<AmbientGlow[]>(createGlowPool());
    const beamsRef = useRef<SweepBeam[]>(createBeamPool());
    const tilesRef = useRef<CelebrationTile[]>(createTilePool());
    const needleCursorRef = useRef(0);
    const glowCursorRef = useRef(0);
    const beamCursorRef = useRef(0);
    const tileCursorRef = useRef(0);
    const rafRef = useRef<number | null>(null);
    const lastTimeRef = useRef(0);
    const reducedMotionRef = useRef(false);

    useEffect(() => {
      const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
      reducedMotionRef.current = Boolean(mq?.matches);
      const onChange = (e: MediaQueryListEvent) => {
        reducedMotionRef.current = e.matches;
      };
      mq?.addEventListener?.('change', onChange);

      const syncSize = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(window.innerWidth * dpr);
        canvas.height = Math.floor(window.innerHeight * dpr);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
      };

      syncSize();
      window.addEventListener('resize', syncSize);
      return () => {
        mq?.removeEventListener?.('change', onChange);
        window.removeEventListener('resize', syncSize);
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      };
    }, []);

    const ensureLoopRunning = () => {
      if (reducedMotionRef.current || rafRef.current !== null) return;
      lastTimeRef.current = performance.now();

      const step = (now: number) => {
        const dt = Math.min(
          0.05,
          Math.max(0.001, (now - lastTimeRef.current) / 1000)
        );
        lastTimeRef.current = now;

        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) {
          rafRef.current = null;
          return;
        }

        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

        let anyAlive = false;

        // 1. Soft radial ambient halos (zero harsh stroke rings)
        const glows = glowsRef.current;
        for (let i = 0; i < glows.length; i += 1) {
          const g = glows[i];
          if (!g.active) continue;
          g.life += dt;
          if (g.life >= g.maxLife) {
            g.active = false;
            continue;
          }
          anyAlive = true;
          const t = g.life / g.maxLife;
          const eased = 1 - Math.pow(1 - t, 3);
          const r = g.radius + (g.maxRadius - g.radius) * eased;
          const alpha = g.peakAlpha * (1 - t) * (1 - t);

          const grad = ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, r);
          grad.addColorStop(0, `rgba(${g.colorRgb}, ${alpha.toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(${g.colorRgb}, ${(alpha * 0.35).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${g.colorRgb}, 0)`);

          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(g.x, g.y, r, 0, Math.PI * 2);
          ctx.fill();
        }

        // 2. Crisp horizontal edge light sweeps (word lock / combo shimmer)
        const beams = beamsRef.current;
        for (let i = 0; i < beams.length; i += 1) {
          const b = beams[i];
          if (!b.active) continue;
          b.life += dt;
          if (b.life >= b.maxLife) {
            b.active = false;
            continue;
          }
          anyAlive = true;
          const t = b.life / b.maxLife;
          const eased = 1 - Math.pow(1 - t, 3);
          const headX = b.x1 + (b.x2 - b.x1) * eased;
          const tailX = b.x1 + (b.x2 - b.x1) * Math.max(0, eased - 0.38);
          const alpha = (t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8) * 0.85;

          const grad = ctx.createLinearGradient(tailX, b.y, headX, b.y);
          grad.addColorStop(0, `rgba(${b.colorRgb}, 0)`);
          grad.addColorStop(0.7, `rgba(${b.colorRgb}, ${(alpha * 0.65).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${b.colorRgb}, ${alpha.toFixed(3)})`);

          ctx.save();
          ctx.strokeStyle = grad;
          ctx.lineWidth = b.thickness;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tailX, b.y);
          ctx.lineTo(headX, b.y);
          ctx.stroke();

          // Soft ambient bloom directly at the beam's leading edge
          const glowR = 16;
          const tipGrad = ctx.createRadialGradient(headX, b.y, 0, headX, b.y, glowR);
          tipGrad.addColorStop(0, `rgba(${b.colorRgb}, ${(alpha * 0.45).toFixed(3)})`);
          tipGrad.addColorStop(1, `rgba(${b.colorRgb}, 0)`);
          ctx.fillStyle = tipGrad;
          ctx.beginPath();
          ctx.arc(headX, b.y, glowR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // 3. Velocity-aligned tapered hairline light needles
        const needles = needlesRef.current;
        for (let i = 0; i < needles.length; i += 1) {
          const n = needles[i];
          if (!n.active) continue;
          n.life += dt;
          if (n.life >= n.maxLife) {
            n.active = false;
            continue;
          }
          anyAlive = true;

          const dragFactor = Math.pow(n.drag, dt * 60);
          n.vx *= dragFactor;
          n.vy = n.vy * dragFactor + n.gravity * dt;
          n.x += n.vx * dt;
          n.y += n.vy * dt;

          const t = n.life / n.maxLife;
          const alpha = (t < 0.12 ? t / 0.12 : Math.pow(1 - (t - 0.12) / 0.88, 1.4)) * 0.78;
          const speed = Math.hypot(n.vx, n.vy);
          const angle = speed > 1 ? Math.atan2(n.vy, n.vx) : -Math.PI / 2;
          const len = Math.max(2.5, n.length * (1 - t * 0.55) * Math.min(1.3, speed / 95 + 0.35));

          ctx.save();
          ctx.translate(n.x, n.y);
          ctx.rotate(angle);
          ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
          ctx.strokeStyle = n.color;
          ctx.lineWidth = n.width * (1 - t * 0.35);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-len, 0);
          ctx.lineTo(0, 0);
          ctx.stroke();
          ctx.restore();
        }

        // 4. Crisp geometric celebration tiles (round completion bursts)
        const tiles = tilesRef.current;
        for (let i = 0; i < tiles.length; i += 1) {
          const p = tiles[i];
          if (!p.active) continue;
          p.life += dt;
          if (p.life >= p.maxLife) {
            p.active = false;
            continue;
          }
          anyAlive = true;

          const dragFactor = Math.pow(p.drag, dt * 60);
          p.vx *= dragFactor;
          p.vy = p.vy * dragFactor + p.gravity * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.angle += p.vAngle * dt;
          p.tilt += p.vTilt * dt;

          const t = p.life / p.maxLife;
          const alpha = t < 0.12 ? t / 0.12 : Math.pow(1 - (t - 0.12) / 0.88, 1.35);
          const scaleY = Math.max(0.28, Math.abs(Math.cos(p.tilt)));

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.scale(1, scaleY);
          ctx.globalAlpha = Math.max(0, Math.min(0.95, alpha));
          ctx.fillStyle = p.color;

          if (p.shape === 'circle') {
            ctx.beginPath();
            ctx.arc(0, 0, p.w * 0.48, 0, Math.PI * 2);
            ctx.fill();
          } else if (p.shape === 'diamond') {
            ctx.beginPath();
            ctx.moveTo(0, -p.h);
            ctx.lineTo(p.w * 0.65, 0);
            ctx.lineTo(0, p.h);
            ctx.lineTo(-p.w * 0.65, 0);
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.roundRect(-p.w / 2, -p.h / 2, p.w, p.h, 1.5);
            ctx.fill();
          }
          ctx.restore();
        }

        if (anyAlive) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
          rafRef.current = null;
        }
      };

      rafRef.current = requestAnimationFrame(step);
    };

    const spawnNeedle = (init: Omit<LightNeedle, 'active' | 'life'>) => {
      if (reducedMotionRef.current) return;
      const pool = needlesRef.current;
      const idx = needleCursorRef.current % pool.length;
      needleCursorRef.current += 1;
      const n = pool[idx];
      n.active = true;
      n.life = 0;
      n.x = init.x;
      n.y = init.y;
      n.vx = init.vx;
      n.vy = init.vy;
      n.length = init.length;
      n.width = init.width;
      n.maxLife = init.maxLife;
      n.color = init.color;
      n.drag = init.drag;
      n.gravity = init.gravity;
    };

    const spawnGlow = (init: Omit<AmbientGlow, 'active' | 'life'>) => {
      if (reducedMotionRef.current) return;
      const pool = glowsRef.current;
      const idx = glowCursorRef.current % pool.length;
      glowCursorRef.current += 1;
      const g = pool[idx];
      g.active = true;
      g.life = 0;
      g.x = init.x;
      g.y = init.y;
      g.radius = init.radius;
      g.maxRadius = init.maxRadius;
      g.maxLife = init.maxLife;
      g.colorRgb = init.colorRgb;
      g.peakAlpha = init.peakAlpha;
    };

    const spawnBeam = (init: Omit<SweepBeam, 'active' | 'life'>) => {
      if (reducedMotionRef.current) return;
      const pool = beamsRef.current;
      const idx = beamCursorRef.current % pool.length;
      beamCursorRef.current += 1;
      const b = pool[idx];
      b.active = true;
      b.life = 0;
      b.x1 = init.x1;
      b.x2 = init.x2;
      b.y = init.y;
      b.maxLife = init.maxLife;
      b.colorRgb = init.colorRgb;
      b.thickness = init.thickness;
    };

    const spawnTile = (init: Omit<CelebrationTile, 'active' | 'life'>) => {
      if (reducedMotionRef.current) return;
      const pool = tilesRef.current;
      const idx = tileCursorRef.current % pool.length;
      tileCursorRef.current += 1;
      const p = pool[idx];
      p.active = true;
      p.life = 0;
      p.x = init.x;
      p.y = init.y;
      p.vx = init.vx;
      p.vy = init.vy;
      p.w = init.w;
      p.h = init.h;
      p.angle = init.angle;
      p.vAngle = init.vAngle;
      p.tilt = init.tilt;
      p.vTilt = init.vTilt;
      p.maxLife = init.maxLife;
      p.color = init.color;
      p.drag = init.drag;
      p.gravity = init.gravity;
      p.shape = init.shape;
    };

    useImperativeHandle(
      ref,
      () => ({
        emitKeySpark(x, y, comboTier) {
          if (reducedMotionRef.current) return;
          const theme = getTierColors(comboTier);
          spawnGlow({
            x,
            y,
            radius: 4,
            maxRadius: 22 + comboTier * 4,
            maxLife: 0.19,
            colorRgb: theme.rgb,
            peakAlpha: 0.16 + comboTier * 0.03,
          });
          const count = comboTier >= 2 ? 3 : 2;
          for (let i = 0; i < count; i += 1) {
            const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.1;
            const speed = 75 + Math.random() * 65;
            spawnNeedle({
              x: x + (Math.random() - 0.5) * 4,
              y: y + (Math.random() - 0.5) * 4,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              length: 7 + Math.random() * 4,
              width: 1.25,
              maxLife: 0.17 + Math.random() * 0.08,
              color: theme.hex[i % theme.hex.length],
              drag: 0.85,
              gravity: 40,
            });
          }
          ensureLoopRunning();
        },

        emitMoraPop(x, y, comboTier) {
          if (reducedMotionRef.current) return;
          const theme = getTierColors(comboTier);
          spawnGlow({
            x,
            y,
            radius: 6,
            maxRadius: 34 + comboTier * 6,
            maxLife: 0.24,
            colorRgb: theme.rgb,
            peakAlpha: 0.22 + comboTier * 0.03,
          });
          for (let i = 0; i < 4; i += 1) {
            const angle = -Math.PI * 0.85 + (Math.PI * 0.7 * i) / 3 + (Math.random() - 0.5) * 0.18;
            const speed = 95 + Math.random() * 65;
            spawnNeedle({
              x,
              y,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              length: 9 + Math.random() * 4,
              width: 1.35,
              maxLife: 0.21 + Math.random() * 0.08,
              color: theme.hex[i % theme.hex.length],
              drag: 0.86,
              gravity: 50,
            });
          }
          ensureLoopRunning();
        },

        emitWordLock(left, right, bottomY, isPerfect) {
          if (reducedMotionRef.current) return;
          const dark = isDarkModeActive();
          const colorRgb = isPerfect
            ? dark
              ? '199, 243, 107'
              : '110, 179, 22'
            : dark
              ? '91, 135, 245'
              : '36, 91, 219';
          const needleColors = isPerfect
            ? dark
              ? ['#C7F36B', '#D8F896', '#9EE445']
              : ['#6EB316', '#8FD129', '#C7F36B']
            : dark
              ? ['#5B87F5', '#8AB0F8']
              : ['#245BDB', '#4B7BF5'];

          spawnBeam({
            x1: left + 12,
            x2: right - 12,
            y: bottomY - 1,
            maxLife: isPerfect ? 0.4 : 0.3,
            colorRgb,
            thickness: isPerfect ? 2.6 : 2.0,
          });

          const count = isPerfect ? 12 : 7;
          const span = Math.max(80, right - left - 36);
          for (let i = 0; i < count; i += 1) {
            const frac = i / (count - 1);
            const px = left + 18 + span * frac + (Math.random() - 0.5) * 14;
            spawnNeedle({
              x: px,
              y: bottomY - 2,
              vx: (Math.random() - 0.5) * 28,
              vy: -(68 + Math.random() * 75),
              length: isPerfect ? 10 + Math.random() * 6 : 7 + Math.random() * 4,
              width: isPerfect ? 1.4 : 1.15,
              maxLife: 0.28 + Math.random() * 0.16,
              color: needleColors[i % needleColors.length],
              drag: 0.9,
              gravity: -15,
            });
          }
          ensureLoopRunning();
        },

        emitComboWave(x, y, comboTier) {
          if (reducedMotionRef.current) return;
          const theme = getTierColors(comboTier);
          spawnBeam({
            x1: x - 46,
            x2: x + 46,
            y: y + 11,
            maxLife: 0.32,
            colorRgb: theme.rgb,
            thickness: 1.8,
          });
          spawnGlow({
            x,
            y,
            radius: 6,
            maxRadius: 38,
            maxLife: 0.28,
            colorRgb: theme.rgb,
            peakAlpha: 0.2,
          });
          ensureLoopRunning();
        },

        emitRoundCelebration(centerX, centerY, rank, isNewBest) {
          if (reducedMotionRef.current) return;
          const dark = isDarkModeActive();
          const isTop = rank === 'S+' || rank === 'S';
          const isGreat = rank === 'A';

          const palette =
            isTop || isNewBest
              ? dark
                ? ['#C7F36B', '#5B87F5', '#FF885E', '#FBBF24', '#F3F4F2']
                : ['#8FD129', '#245BDB', '#FF885E', '#F59E0B', '#C7F36B']
              : isGreat
                ? dark
                  ? ['#C7F36B', '#5B87F5', '#8AB0F8']
                  : ['#245BDB', '#8FD129', '#5B87F5']
                : dark
                  ? ['#5B87F5', '#8AB0F8', '#C7F36B']
                  : ['#245BDB', '#5B87F5', '#A3E635'];

          const glowRgb =
            rank === 'S+'
              ? dark
                ? '199, 243, 107'
                : '132, 204, 22'
              : isNewBest
                ? '255, 136, 94'
                : dark
                  ? '91, 135, 245'
                  : '36, 91, 219';

          // Warm radiant bloom behind the Rank Seal
          spawnGlow({
            x: centerX,
            y: centerY,
            radius: 18,
            maxRadius: isTop || isNewBest ? 170 : 120,
            maxLife: 0.72,
            colorRgb: glowRgb,
            peakAlpha: isTop || isNewBest ? 0.32 : 0.22,
          });

          // Crisp twin horizontal optical sweeps framing the result header
          const sweepSpan = Math.min(340, window.innerWidth * 0.42);
          spawnBeam({
            x1: centerX - sweepSpan * 0.45,
            x2: centerX + sweepSpan,
            y: centerY + 34,
            maxLife: 0.56,
            colorRgb: glowRgb,
            thickness: 2.4,
          });

          // Radial optical light needles bursting cleanly from the emblem
          const needleCount = isTop || isNewBest ? 24 : isGreat ? 16 : 10;
          for (let i = 0; i < needleCount; i += 1) {
            const angle =
              (Math.PI * 2 * i) / needleCount + (Math.random() - 0.5) * 0.22;
            const speed = (isTop || isNewBest ? 190 : 140) + Math.random() * 140;
            spawnNeedle({
              x: centerX + Math.cos(angle) * 14,
              y: centerY + Math.sin(angle) * 14,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed - 35,
              length: 14 + Math.random() * 10,
              width: 1.65,
              maxLife: 0.42 + Math.random() * 0.22,
              color: palette[i % palette.length],
              drag: 0.91,
              gravity: 90,
            });
          }

          // Architectural geometric confetti tiles (crisp rectangles, diamonds, and brand dots)
          const tileCount = isTop || isNewBest ? 46 : isGreat ? 28 : 16;
          const shapes: CelebrationTile['shape'][] = ['rect', 'rect', 'diamond', 'circle'];
          for (let i = 0; i < tileCount; i += 1) {
            const fanAngle =
              -Math.PI * 0.92 + Math.random() * Math.PI * 0.84;
            const speed = (isTop || isNewBest ? 220 : 170) + Math.random() * 240;
            spawnTile({
              x: centerX + (Math.random() - 0.5) * 44,
              y: centerY + (Math.random() - 0.5) * 24,
              vx: Math.cos(fanAngle) * speed * (0.85 + Math.random() * 0.5),
              vy: Math.sin(fanAngle) * speed - 70,
              w: 6 + Math.random() * 5,
              h: 3.5 + Math.random() * 3.5,
              angle: Math.random() * Math.PI * 2,
              vAngle: (Math.random() - 0.5) * 9,
              tilt: Math.random() * Math.PI,
              vTilt: 5 + Math.random() * 8,
              maxLife: 0.95 + Math.random() * 0.65,
              color: palette[i % palette.length],
              drag: 0.955,
              gravity: 340 + Math.random() * 120,
              shape: shapes[i % shapes.length],
            });
          }

          ensureLoopRunning();
        },
      }),
      []
    );

    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-testid="typing-fx-canvas"
        className="fixed inset-0 z-20 pointer-events-none w-full h-full"
      />
    );
  }
);
