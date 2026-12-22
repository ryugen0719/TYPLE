import { useEffect, useRef } from 'react';
import { Layers } from 'lucide-react';
import {
  evaluateReviewFlightPoint,
  type FlightEndpoints,
} from '../utils/reviewFlight';

export interface ReviewFlightItem {
  id: number;
  label: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

interface ReviewEnrollFlightProps {
  flights: ReviewFlightItem[];
  onFlightComplete: (id: number) => void;
}

const FLIGHT_DURATION_MS = 560;

function FlyingReviewCard({
  flight,
  onComplete,
}: {
  flight: ReviewFlightItem;
  onComplete: (id: number) => void;
}) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (mq?.matches) {
      if (!completedRef.current) {
        completedRef.current = true;
        onCompleteRef.current(flight.id);
      }
      return;
    }

    const endpoints: FlightEndpoints = {
      fromX: flight.fromX,
      fromY: flight.fromY,
      toX: flight.toX,
      toY: flight.toY,
    };

    const startTime = performance.now();
    let rafId: number | null = null;

    const frame = (now: number) => {
      const progress = Math.min(1, (now - startTime) / FLIGHT_DURATION_MS);
      const pt = evaluateReviewFlightPoint(endpoints, progress);
      const el = cardRef.current;
      if (el) {
        el.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${pt.scale.toFixed(3)}) rotate(${pt.rotateDeg.toFixed(2)}deg)`;
        el.style.opacity = pt.opacity.toFixed(3);
      }

      if (progress < 1) {
        rafId = requestAnimationFrame(frame);
      } else if (!completedRef.current) {
        completedRef.current = true;
        onCompleteRef.current(flight.id);
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [flight.fromX, flight.fromY, flight.id, flight.toX, flight.toY]);

  return (
    <div
      ref={cardRef}
      data-testid="review-enroll-flight-card"
      style={{
        transform: `translate3d(${flight.fromX}px, ${flight.fromY}px, 0) translate(-50%, -50%) scale(1)`,
        opacity: 1,
        willChange: 'transform, opacity',
      }}
      className="fixed left-0 top-0 z-50 pointer-events-none select-none flex items-center gap-2 max-w-[230px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#1E2229] border border-[#FF885E] shadow-[0_12px_28px_-6px_rgba(255,136,94,0.34),0_4px_10px_-2px_rgba(0,0,0,0.12)] dark:shadow-[0_12px_28px_-6px_rgba(255,136,94,0.28),0_4px_12px_rgba(0,0,0,0.45)]"
    >
      <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-[#FF885E]/18 text-[#B8421B] dark:text-[#FF885E] shrink-0">
        <Layers className="w-3.5 h-3.5" aria-hidden="true" />
      </span>
      <div className="min-w-0 leading-tight">
        <span className="block text-[9px] font-bold tracking-wider text-[#B8421B] dark:text-[#FF885E]">
          復習デッキへ
        </span>
        <span className="block font-reading text-xs font-bold text-[#202124] dark:text-[#F3F4F2] truncate">
          {flight.label}
        </span>
      </div>
    </div>
  );
}

/**
 * Resolves the viewport center coordinates of the currently visible Review tab
 * (desktop header tab or mobile bottom/secondary header tab).
 */
export function resolveReviewTabCoordinates(): { x: number; y: number } {
  if (typeof document === 'undefined') {
    return { x: 400, y: 28 };
  }
  const desktop = document.querySelector<HTMLElement>(
    '[data-testid="mode-review"]'
  );
  if (desktop) {
    const r = desktop.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
  }
  const mobile = document.querySelector<HTMLElement>(
    '[data-testid="mobile-mode-review"]'
  );
  if (mobile) {
    const r = mobile.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
  }
  return { x: window.innerWidth * 0.44, y: 28 };
}

export function ReviewEnrollFlight({
  flights,
  onFlightComplete,
}: ReviewEnrollFlightProps) {
  if (flights.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      data-testid="review-enroll-flight-layer"
      className="fixed inset-0 z-50 pointer-events-none overflow-hidden"
    >
      {flights.map((flight) => (
        <FlyingReviewCard
          key={flight.id}
          flight={flight}
          onComplete={onFlightComplete}
        />
      ))}
    </div>
  );
}
