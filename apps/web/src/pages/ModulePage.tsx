import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { CURRENT_PHASE, PHASES, getModule, type ModuleId } from '@sls/shared';
import { Badge, Button } from '@sls/ui';
import { MODULE_ICONS } from '../components/module-icons';

/** Honest placeholder for a module that has not been built yet. It stores and shows no data. */
export function ModulePage({ moduleId }: { moduleId: ModuleId }) {
  const module = getModule(moduleId);
  const Icon = MODULE_ICONS[module.id];
  const phasesAway = module.phase - CURRENT_PHASE;

  return (
    <div className="max-w-3xl">
      <div className="flex items-center gap-4">
        <span className="grid size-12 place-items-center rounded-panel bg-surface text-primary">
          <Icon aria-hidden className="size-6" />
        </span>
        <Badge variant="outline">
          Phase {module.phase}: {PHASES[module.phase]}
        </Badge>
      </div>

      <h1 className="mt-6 font-display text-[clamp(2rem,5vw,3rem)] leading-[1.05] font-semibold tracking-[-0.035em]">
        {module.label}
      </h1>
      <p className="mt-4 max-w-prose text-lg leading-relaxed text-muted-foreground">
        {module.summary}
      </p>

      <div className="mt-8 rounded-panel border border-dashed border-border p-5">
        <h2 className="font-medium">Not built yet</h2>
        <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-muted-foreground">
          This module arrives in Phase {module.phase}
          {phasesAway > 0
            ? `, ${phasesAway} phase${phasesAway === 1 ? '' : 's'} after the current build`
            : ''}
          . Until then nothing here records or displays data, so you won't see sample numbers
          standing in for your own.
        </p>
      </div>

      <Button asChild variant="ghost" className="mt-8 -ml-3">
        <Link to="/">
          <ArrowLeft aria-hidden />
          Back to dashboard
        </Link>
      </Button>
    </div>
  );
}
