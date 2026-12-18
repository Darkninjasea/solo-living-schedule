import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/utils';

export const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap [&_svg]:size-3',
  {
    variants: {
      variant: {
        default: 'bg-primary/12 text-primary ring-1 ring-primary/20 ring-inset',
        muted: 'bg-surface text-muted-foreground ring-1 ring-[rgb(156_175_196/0.12)] ring-inset',
        outline: 'border border-input text-muted-foreground',
        success: 'bg-success/12 text-success ring-1 ring-success/20 ring-inset',
        warning: 'bg-warning/12 text-warning ring-1 ring-warning/20 ring-inset',
        destructive: 'bg-destructive/12 text-destructive ring-1 ring-destructive/20 ring-inset',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
