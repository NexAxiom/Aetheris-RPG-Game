import { useEffect, useState } from 'react';

interface LoadingScreenProps {
  visible: boolean;
  progress: number;
  stepLabel: string;
}

export function LoadingScreen({ visible, progress, stepLabel }: LoadingScreenProps) {
  const [rendered, setRendered] = useState(true);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (visible) {
      setRendered(true);
      return;
    }
    const timer = window.setTimeout(() => setRendered(false), 520);
    return () => window.clearTimeout(timer);
  }, [visible]);

  if (!rendered) return null;

  const clamped = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      id="aetheris-loading-screen"
      role="status"
      aria-live="polite"
      aria-label={`Loading Aetheris: ${clamped}%`}
      className={`fixed inset-0 z-[1500] flex flex-col justify-between overflow-hidden bg-[#0b101d] transition-opacity duration-500 ${
        visible ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      {/* Full-bleed RPG Key Art with CSS fallback */}
      {!imgFailed ? (
        <img
          src="/loading-art.jpg"
          alt="Kael overlooking the Shattered Valley monolith"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 h-full w-full scale-[1.03] object-cover object-center transition-transform duration-[4000ms] ease-out"
        />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,rgba(56,189,248,0.22),rgba(245,158,11,0.12)_32%,#0b101d_74%)]"
        />
      )}

      {/* Measured contrast scrim so title & progress indicator stay crisp across portrait & landscape */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-[#060913]/92 via-[#080d18]/22 to-[#060913]/58"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,transparent_30%,rgba(6,9,19,0.52)_100%)]"
      />

      {/* Top minimal crest & title */}
      <div className="relative z-10 flex flex-col items-center px-6 pt-[max(24px,env(safe-area-inset-top))] text-center">
        <div className="flex items-center gap-2.5 text-[11px] font-semibold tracking-[0.26em] text-[#fde68a]/90 uppercase drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)]">
          <span>The Shattered Aether</span>
        </div>
        <h1 className="mt-1 font-['Cinzel',serif] text-[clamp(1.8rem,4.4vw,3.1rem)] font-bold tracking-[0.14em] text-[#fef9c3] drop-shadow-[0_4px_18px_rgba(0,0,0,0.8)]">
          AETHERIS
        </h1>
      </div>

      {/* Bottom RPG Loading Bar & Real Step Progress */}
      <div className="relative z-10 mx-auto w-full max-w-2xl px-6 pb-[max(24px,calc(env(safe-area-inset-bottom)+16px))]">
        <div className="mb-2 flex items-baseline justify-between gap-4 text-xs font-medium tracking-wide text-slate-100 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
          <span className="truncate text-slate-200">{stepLabel}</span>
          <span className="shrink-0 font-mono text-[12px] font-semibold tabular-nums text-[#fef08a]">
            {clamped}%
          </span>
        </div>

        {/* Ornate hairline progress track */}
        <div className="relative h-2 w-full overflow-hidden rounded-full border border-[#f6d57a]/45 bg-[#0a0f1c]/80 shadow-[0_2px_14px_rgba(0,0,0,0.65)]">
          <div
            className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[#f59e0b] via-[#fde047] to-[#7dd3fc] transition-transform duration-300 ease-out"
            style={{ transform: `scaleX(${clamped / 100})` }}
          />
          {/* Subtle central crystal highlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/55 to-transparent"
          />
        </div>
      </div>
    </div>
  );
}
