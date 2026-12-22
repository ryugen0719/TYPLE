export interface FlightPoint {
  x: number;
  y: number;
  scale: number;
  rotateDeg: number;
  opacity: number;
}

export interface FlightEndpoints {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export function clamp01(t: number): number {
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.min(1, t));
}

export function easeOutExpo(t: number): number {
  const c = clamp01(t);
  return c === 1 ? 1 : 1 - Math.pow(2, -10 * c);
}

export function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * Computes a smooth upward-sweeping quadratic Bezier trajectory from a card
 * origin to the top-bar Review tab, paired with tactile lift-then-tuck scaling.
 */
export function evaluateReviewFlightPoint(
  endpoints: FlightEndpoints,
  rawProgress: number
): FlightPoint {
  const t = clamp01(rawProgress);
  const eased = easeInOutCubic(t);

  const dx = endpoints.toX - endpoints.fromX;
  const dy = endpoints.toY - endpoints.fromY;
  const dist = Math.hypot(dx, dy);

  // Arc lifts gracefully above the straight line, leaning slightly toward horizontal midpoint
  const arcLift = Math.max(48, Math.min(150, dist * 0.28));
  const controlX = endpoints.fromX + dx * 0.42;
  const controlY = Math.min(endpoints.fromY, endpoints.toY) - arcLift;

  const inv = 1 - eased;
  const x =
    inv * inv * endpoints.fromX +
    2 * inv * eased * controlX +
    eased * eased * endpoints.toX;
  const y =
    inv * inv * endpoints.fromY +
    2 * inv * eased * controlY +
    eased * eased * endpoints.toY;

  // Brief tactile pop-up at launch (1.0 -> 1.08), then neatly tucks into the tab (0.34)
  const scale =
    t < 0.16
      ? 1 + (t / 0.16) * 0.08
      : 1.08 - ((t - 0.16) / 0.84) * 0.74;

  // Gentle tilt along horizontal direction that settles upright on landing
  const leanDir = dx >= 0 ? 1 : -1;
  const rotateDeg = Math.sin(t * Math.PI) * 9 * leanDir;

  // Crisp full visibility through the arc, fading cleanly in the final 16% as it docks
  const opacity = t < 0.84 ? 1 : Math.max(0, 1 - (t - 0.84) / 0.16);

  return { x, y, scale, rotateDeg, opacity };
}

/**
 * Interpolates a numeric KPI for smooth count-up reveals on the summary screen.
 */
export function interpolateCountUp(
  target: number,
  rawProgress: number,
  decimals = 0
): number {
  if (!Number.isFinite(target) || target <= 0) return 0;
  const t = easeOutExpo(rawProgress);
  const val = target * t;
  if (decimals <= 0) {
    return rawProgress >= 1 ? Math.round(target) : Math.round(val);
  }
  const factor = Math.pow(10, decimals);
  return rawProgress >= 1
    ? Math.round(target * factor) / factor
    : Math.round(val * factor) / factor;
}
