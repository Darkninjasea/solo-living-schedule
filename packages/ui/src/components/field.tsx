import * as React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '../lib/utils';
import { Input } from './input';
import { Label } from './label';

export interface FieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  hint?: string;
  error?: string;
}

/** Labelled input with hint and error text wired up for assistive technology. */
export const Field = React.forwardRef<HTMLInputElement, FieldProps>(
  ({ id, label, hint, error, className, type, ...props }, ref) => {
    const secret = type === 'password';
    const [shown, setShown] = React.useState(false);
    const hintId = hint ? `${id}-hint` : undefined;
    const errorId = error ? `${id}-error` : undefined;
    const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
    return (
      <div className={cn('flex flex-col gap-2', className)}>
        <Label htmlFor={id}>{label}</Label>
        <div className="relative">
          <Input
            id={id}
            ref={ref}
            type={secret && shown ? 'text' : type}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={secret ? 'pr-12' : undefined}
            {...props}
          />
          {secret && (
            <button
              type="button"
              aria-controls={id}
              onClick={() => setShown((s) => !s)}
              className="absolute inset-y-0 right-0 grid w-11 cursor-pointer place-items-center rounded-control text-muted-foreground transition-colors duration-150 hover:text-foreground"
            >
              {shown ? (
                <EyeOff aria-hidden className="size-4" />
              ) : (
                <Eye aria-hidden className="size-4" />
              )}
              <span className="sr-only">{shown ? 'Hide password' : 'Show password'}</span>
            </button>
          )}
        </div>
        {error ? (
          <p id={errorId} className="text-sm text-destructive">
            {error}
          </p>
        ) : hint ? (
          <p id={hintId} className="text-sm text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
    );
  },
);
Field.displayName = 'Field';
