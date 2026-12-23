import { useCountUp } from '../lib/motion';

/** A figure that counts to its value once. `value` is a whole number (centavos for money). */
export function AnimatedNumber({
  id,
  value,
  format = String,
  className,
}: {
  /** Names the figure, so it only counts again when its value changes. */
  id: string;
  value: number;
  format?: (n: number) => string;
  className?: string;
}) {
  const ref = useCountUp(id, value, format);
  return (
    <span ref={ref} className={className}>
      {format(value)}
    </span>
  );
}
