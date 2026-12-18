import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/utils';

export const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-control text-sm font-medium transition-[background-color,background-image,border-color,box-shadow,color,opacity,transform] duration-200 ease-out-soft active:translate-y-px disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-primary bg-[linear-gradient(180deg,var(--color-primary),var(--color-primary-strong))] font-semibold text-primary-foreground shadow-[var(--shadow-button)] hover:shadow-[var(--shadow-button),0_0_30px_-6px_rgb(101_217_255/0.7)] hover:brightness-[1.06]',
        secondary:
          'border border-[rgb(156_175_196/0.12)] bg-surface/80 text-secondary-foreground shadow-[inset_0_1px_0_rgb(243_247_252/0.07)] hover:border-[rgb(156_175_196/0.2)] hover:bg-surface',
        outline:
          'border border-input bg-background/30 text-foreground shadow-[inset_0_1px_0_rgb(243_247_252/0.04)] hover:border-primary/50 hover:bg-primary/[0.06] hover:text-primary',
        ghost: 'text-muted-foreground hover:bg-[rgb(243_247_252/0.05)] hover:text-foreground',
        destructive:
          'border border-destructive/25 bg-destructive/12 text-destructive hover:border-destructive/40 hover:bg-destructive/20',
        link: 'h-auto px-0 text-primary underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        default: 'h-10 px-4',
        lg: 'h-11 px-6 text-[0.9375rem]',
        icon: 'size-10',
        'icon-sm': 'size-8',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        {...(asChild ? {} : { type: type ?? 'button' })}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
