import { Toaster as SonnerToaster, toast } from 'sonner';

export { toast };

export function Toaster() {
  return (
    <SonnerToaster
      theme="dark"
      position="bottom-right"
      // On phones, clear the app's floating bottom bar.
      mobileOffset={{ bottom: 'calc(6.25rem + env(safe-area-inset-bottom))' }}
      closeButton
      toastOptions={{
        classNames: {
          toast: 'glass-strong! rounded-panel! text-foreground! font-sans!',
          description: 'text-muted-foreground!',
          success: '[&_[data-icon]]:text-success!',
          error: '[&_[data-icon]]:text-destructive!',
        },
      }}
    />
  );
}
