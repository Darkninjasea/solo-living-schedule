import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../lib/utils';

/** How long the closing motion runs (matches --animate-dialog-out). */
const CLOSE_MS = 150;

/**
 * A dialog whose content is usually `{record && <Form record={record} />}`: when the record is
 * cleared the content disappears at once, leaving nothing to animate out. This keeps the last
 * content on screen for the closing motion, and gives every opening a fresh copy so a form never
 * reopens with what was typed last time.
 */
export function Dialog({
  open,
  children,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Root>) {
  const [last, setLast] = React.useState<{ content: React.ReactNode; opening: number }>({
    content: null,
    opening: 0,
  });
  const [wasOpen, setWasOpen] = React.useState(false);
  const isOpen = open === true;
  const filled = Boolean(children);

  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setLast((l) => ({ content: children, opening: l.opening + 1 }));
  } else if (isOpen && filled && last.content !== children) {
    setLast((l) => ({ ...l, content: children }));
  }

  const holding = open === false && !filled && last.content !== null;
  React.useEffect(() => {
    if (!holding) return;
    const timer = setTimeout(() => setLast((l) => ({ ...l, content: null })), CLOSE_MS + 30);
    return () => clearTimeout(timer);
  }, [holding]);

  if (open === undefined) {
    return <DialogPrimitive.Root {...props}>{children}</DialogPrimitive.Root>;
  }
  return (
    <DialogPrimitive.Root open={open} {...props}>
      <React.Fragment key={last.opening}>{holding ? last.content : children}</React.Fragment>
    </DialogPrimitive.Root>
  );
}
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  className,
  children,
  title,
  description,
  size = 'md',
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/70 backdrop-blur-sm data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
      <DialogPrimitive.Content
        className={cn(
          'glass-strong fixed top-1/2 left-1/2 z-50 flex data-[state=closed]:animate-dialog-out data-[state=open]:animate-dialog-in max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-shell outline-none',
          size === 'sm' && 'max-w-md',
          size === 'md' && 'max-w-xl',
          size === 'lg' && 'max-w-2xl',
          className,
        )}
        {...props}
      >
        <div className="flex items-start gap-4 px-6 pt-6 pb-2">
          <div className="min-w-0 flex-1">
            <DialogPrimitive.Title className="font-display text-lg font-semibold tracking-[-0.01em]">
              {title}
            </DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="mt-1 text-sm text-muted-foreground">
                {description}
              </DialogPrimitive.Description>
            ) : (
              <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
            )}
          </div>
          <DialogPrimitive.Close
            className="-mt-1 -mr-2 inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-control pointer-coarse:size-11 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
            aria-label="Close"
          >
            <X className="size-4" aria-hidden />
          </DialogPrimitive.Close>
        </div>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('min-h-0 flex-1 overflow-y-auto px-6 py-4', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex flex-wrap items-center justify-end gap-2 border-t px-6 py-4', className)}
      {...props}
    />
  );
}

/** A search-and-jump overlay near the top of the screen: the title is for screen readers only. */
export function CommandDialogContent({
  title,
  className,
  children,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { title: string }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/70 backdrop-blur-sm data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
      <DialogPrimitive.Content
        className={cn(
          'glass-strong fixed inset-x-3 top-3 z-50 mx-auto flex max-h-[min(36rem,calc(100dvh-1.5rem))] max-w-2xl flex-col overflow-hidden rounded-shell outline-none data-[state=closed]:animate-dialog-out data-[state=open]:animate-dialog-in sm:top-[12dvh]',
          className,
        )}
        {...props}
      >
        <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
