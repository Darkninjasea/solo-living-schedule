import * as React from 'react';
import { cn } from '../lib/utils';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = 'text', ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      'h-11 w-full min-w-0 rounded-control border border-input bg-background/70 px-3 text-base text-foreground shadow-[var(--shadow-well)] placeholder:text-muted-foreground/70',
      'transition-[border-color,box-shadow,background-color] duration-150 outline-none hover:border-[rgb(156_175_196/0.34)]',
      'focus-visible:border-primary/80 focus-visible:shadow-glow focus-visible:outline-none',
      'aria-invalid:border-destructive aria-invalid:focus-visible:shadow-none',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';
