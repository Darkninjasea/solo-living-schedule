import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@sls/ui';

const R = 42;
const LENGTH = 2 * Math.PI * R;

/** A share of a whole as a ring that draws itself to the value. */
export function ProgressRing({
  percent,
  label,
  children,
  className,
}: {
  percent: number;
  /** What is being measured, for screen readers. */
  label: string;
  children?: ReactNode;
  className?: string;
}) {
  const value = Math.max(0, Math.min(100, percent));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className={cn('relative grid aspect-square place-items-center', className)}
    >
      <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 -rotate-90">
        <circle cx="50" cy="50" r={R} fill="none" strokeWidth="8" className="stroke-surface" />
        <circle
          cx="50"
          cy="50"
          r={R}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - value / 100)}
          className={cn(
            'animate-ring stroke-success transition-[stroke-dashoffset] duration-(--duration-slow) ease-out-soft',
            value === 0 && 'opacity-0',
          )}
          style={{ '--ring': LENGTH } as CSSProperties}
        />
      </svg>
      <div className="relative text-center">{children}</div>
    </div>
  );
}
