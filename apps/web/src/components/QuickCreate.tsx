import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  cn,
} from '@sls/ui';
import { useAccess } from '../hooks/useAccess';
import { preloadPath } from '../pages/registry';
import { CREATE_ENTRIES } from './quick-create';

/** One button for the things recorded most: in the top bar, and floating on a phone. */
export function QuickCreate({ floating = false }: { floating?: boolean }) {
  const navigate = useNavigate();
  const { can } = useAccess();
  const entries = CREATE_ENTRIES.filter((e) => can(e.permission));
  if (entries.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {floating ? (
          <Button
            size="icon"
            aria-label="Quick create"
            className="group fixed right-4 bottom-[calc(6.25rem+env(safe-area-inset-bottom))] z-30 size-14 rounded-full lg:hidden"
          >
            <Plus
              aria-hidden
              className="size-6 transition-transform duration-(--duration-base) ease-spring group-data-[state=open]:rotate-45"
            />
          </Button>
        ) : (
          <Button variant="secondary" aria-label="Quick create" className="group">
            <Plus
              aria-hidden
              className="transition-transform duration-(--duration-base) ease-spring group-data-[state=open]:rotate-45"
            />
            Create
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={floating ? 'top' : 'bottom'} className="w-72">
        {entries.map(({ id, label, hint, to, Icon }) => (
          <DropdownMenuItem
            key={id}
            onFocus={() => preloadPath(to)}
            onSelect={() => navigate(to)}
            className="gap-3"
          >
            <span
              className={cn('icon-chip grid size-9 shrink-0 place-items-center rounded-control')}
            >
              <Icon aria-hidden className="text-primary!" />
            </span>
            <span className="min-w-0">
              <span className="block font-medium">{label}</span>
              <span className="block text-xs text-muted-foreground">{hint}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
