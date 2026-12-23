import * as React from 'react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import * as ToggleGroupPrimitive from '@radix-ui/react-toggle-group';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../lib/utils';

const controlBase =
  'w-full min-w-0 rounded-control border border-input bg-background px-3 text-base text-foreground shadow-[var(--shadow-well)] transition-[border-color,box-shadow,background-color] duration-150 outline-none hover:border-[rgb(156_175_196/0.34)] focus-visible:border-primary/80 focus-visible:bg-background/80 focus-visible:shadow-glow aria-invalid:border-destructive disabled:cursor-not-allowed disabled:opacity-50';

/** Native select (accessible and mobile-friendly), styled to match inputs. */
export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <div className="relative">
    <select
      ref={ref}
      className={cn(controlBase, 'h-11 appearance-none pr-9', className)}
      {...props}
    >
      {children}
    </select>
    <ChevronDown
      aria-hidden
      className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
    />
  </div>
));
Select.displayName = 'Select';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(controlBase, 'min-h-20 py-2 leading-relaxed', className)}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export const Checkbox = React.forwardRef<
  React.ComponentRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      'peer grid size-5 shrink-0 place-items-center rounded-[6px] border border-input bg-background/60 transition-[background-color,border-color,box-shadow,transform] duration-(--duration-micro) active:scale-90',
      'hover:border-primary/70 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=checked]:shadow-[0_0_16px_-2px_rgb(0_229_255/0.6)]',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator>
      <Check className="size-3.5 animate-check-in" strokeWidth={3} aria-hidden />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = 'Checkbox';

/** Single-choice segmented control (radio semantics via Radix ToggleGroup). */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  label,
  className,
  size = 'default',
}: {
  value: T;
  onValueChange: (value: T) => void;
  options: Array<{ value: T; label: React.ReactNode; ariaLabel?: string }>;
  label: string;
  className?: string;
  size?: 'sm' | 'default';
}) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      value={value}
      onValueChange={(v) => v && onValueChange(v as T)}
      aria-label={label}
      className={cn(
        'inline-flex rounded-control border border-input bg-background/50 p-0.5 shadow-[var(--shadow-well)]',
        className,
      )}
    >
      {options.map((o) => (
        <ToggleGroupPrimitive.Item
          key={o.value}
          value={o.value}
          aria-label={o.ariaLabel}
          className={cn(
            'cursor-pointer rounded-[8px] font-medium text-muted-foreground transition-[color,background-color,box-shadow] duration-200 hover:text-foreground',
            'data-[state=on]:bg-surface data-[state=on]:bg-[linear-gradient(180deg,rgb(0_229_255/0.2),rgb(49_139_255/0.08))] data-[state=on]:text-foreground data-[state=on]:shadow-[inset_0_0_0_1px_rgb(0_229_255/0.32),inset_0_1px_0_rgb(243_247_252/0.08)]',
            size === 'sm'
              ? 'h-7 px-2.5 text-xs pointer-coarse:h-10'
              : 'h-8 px-3 text-sm pointer-coarse:h-10',
          )}
        >
          {o.label}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  );
}

/** Multi-choice chips, e.g. weekdays. */
export function ToggleChips<T extends string>({
  values,
  onValuesChange,
  options,
  label,
}: {
  values: T[];
  onValuesChange: (values: T[]) => void;
  options: Array<{ value: T; label: string; ariaLabel?: string }>;
  label: string;
}) {
  return (
    <ToggleGroupPrimitive.Root
      type="multiple"
      value={values}
      onValueChange={(v) => onValuesChange(v as T[])}
      aria-label={label}
      className="flex flex-wrap gap-1.5"
    >
      {options.map((o) => (
        <ToggleGroupPrimitive.Item
          key={o.value}
          value={o.value}
          aria-label={o.ariaLabel ?? o.label}
          className="h-8 min-w-9 pointer-coarse:h-11 pointer-coarse:min-w-11 cursor-pointer rounded-full border border-input bg-background/30 px-2.5 text-xs font-medium text-muted-foreground transition-colors duration-200 hover:border-primary/50 hover:text-foreground data-[state=on]:border-primary/70 data-[state=on]:bg-primary/15 data-[state=on]:text-primary data-[state=on]:shadow-[0_0_16px_-6px_rgb(0_229_255/0.6)]"
        >
          {o.label}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  );
}
