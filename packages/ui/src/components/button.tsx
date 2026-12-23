import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/utils';

export const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-control text-sm font-medium transition-[background-color,background-image,border-color,box-shadow,color,opacity,transform] duration-(--duration-micro) ease-out active:translate-y-px active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'action font-semibold text-primary-foreground hover:bg-[color-mix(in_srgb,var(--color-primary),white_22%)]',
        secondary:
          'border border-input bg-surface/80 text-secondary-foreground shadow-[inset_0_1px_0_rgb(214_232_255/0.08)] hover:border-primary/50 hover:bg-surface hover:shadow-[0_0_22px_-8px_rgb(0_229_255/0.6)]',
        outline:
          'border border-input bg-card/40 text-foreground hover:border-primary/50 hover:bg-surface/70 hover:shadow-[0_0_22px_-8px_rgb(0_229_255/0.6)]',
        ghost: 'text-muted-foreground hover:bg-surface/80 hover:text-foreground',
        destructive:
          'border border-destructive/25 bg-destructive/12 text-destructive hover:border-destructive/40 hover:bg-destructive/20',
        link: 'h-auto px-0 text-primary underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-8 px-3 text-xs pointer-coarse:h-11',
        default: 'h-10 px-4 pointer-coarse:h-11',
        lg: 'h-11 px-6 text-[0.9375rem]',
        icon: 'size-10 pointer-coarse:size-11',
        'icon-sm': 'size-8 pointer-coarse:size-11',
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
