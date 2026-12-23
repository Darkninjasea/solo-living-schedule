import * as React from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '../lib/utils';

export const Switch = React.forwardRef<
  React.ComponentRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitive.Root
    ref={ref}
    className={cn(
      'peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-input bg-background/60 p-0.5 shadow-[var(--shadow-well)] transition-[background-color,border-color,box-shadow] duration-(--duration-base)',
      'data-[state=checked]:border-primary/60 data-[state=checked]:bg-primary/30 data-[state=checked]:shadow-[0_0_18px_-4px_rgb(0_229_255/0.55)]',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  >
    <SwitchPrimitive.Thumb
      className={cn(
        'pointer-events-none block size-[18px] rounded-full bg-muted-foreground shadow-[0_1px_3px_rgb(0_0_0/0.4)] transition-transform duration-(--duration-base) ease-spring',
        'data-[state=checked]:translate-x-5 data-[state=checked]:bg-foreground data-[state=checked]:shadow-glow',
      )}
    />
  </SwitchPrimitive.Root>
));
Switch.displayName = 'Switch';
