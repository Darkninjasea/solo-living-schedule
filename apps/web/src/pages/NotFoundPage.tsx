import { Link } from 'react-router';
import { Button } from '@sls/ui';

export function NotFoundPage() {
  return (
    <div className="max-w-xl py-10">
      <h1 className="font-display text-[2rem] leading-tight font-semibold tracking-[-0.035em]">
        This page doesn't exist
      </h1>
      <p className="mt-3 text-muted-foreground">
        Check the address, or head back to your dashboard.
      </p>
      <Button asChild className="mt-6">
        <Link to="/">Go to dashboard</Link>
      </Button>
    </div>
  );
}
