import { useDeferredValue, useEffect, useId, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CornerDownLeft, Search } from 'lucide-react';
import { useNavigate } from 'react-router';
import { formatPeso, parseMoney, type SearchKind } from '@sls/shared';
import { CommandDialogContent, Dialog, Spinner, cn } from '@sls/ui';
import { useAccess } from '../hooks/useAccess';
import { formatDateLabel } from '../features/schedule/calendar-utils';
import { preloadPath } from '../pages/registry';
import { errorMessage } from '../services/api';
import { searchApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';
import { useUiStore } from '../stores/ui';
import { MODULE_ICONS } from './module-icons';
import { CREATE_ENTRIES } from './quick-create';
import { useNavEntries } from './useNavEntries';
import type { NavEntry } from './partner-nav';

const KIND: Record<SearchKind, { name: string; Icon: NavEntry['Icon'] }> = {
  task: { name: 'Task', Icon: MODULE_ICONS.tasks },
  event: { name: 'Event', Icon: MODULE_ICONS.schedule },
  transaction: { name: 'Transaction', Icon: MODULE_ICONS.finance },
  bill: { name: 'Bill', Icon: MODULE_ICONS.bills },
  savings: { name: 'Savings goal', Icon: MODULE_ICONS.savings },
  recipe: { name: 'Recipe', Icon: MODULE_ICONS.recipes },
  habit: { name: 'Habit', Icon: MODULE_ICONS.habits },
  goal: { name: 'Goal', Icon: MODULE_ICONS.goals },
  chore: { name: 'Chore', Icon: MODULE_ICONS.household },
};

interface Option {
  key: string;
  label: string;
  detail: string;
  to: string;
  Icon: NavEntry['Icon'];
  muted?: boolean;
}

const money = (amount: string) => {
  const cents = parseMoney(amount.replace('-', ''));
  return `${amount.startsWith('-') ? '−' : ''}${formatPeso(cents)}`;
};

/** Search everything you can open, or jump to a page. Ctrl or Cmd with K opens it anywhere. */
export default function CommandPalette() {
  const open = useUiStore((s) => s.searchOpen);
  const setOpen = useUiStore((s) => s.setSearchOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {open && <Body onClose={() => setOpen(false)} />}
    </Dialog>
  );
}

function Body({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { can } = useAccess();
  const pages = useNavEntries();
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [settled, setSettled] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const q = useDeferredValue(text.trim());

  useEffect(() => {
    const timer = setTimeout(() => setSettled(text.trim()), 180);
    return () => clearTimeout(timer);
  }, [text]);

  const searching = settled.length >= 2;
  const results = useQuery({
    queryKey: queryKeys.search(settled),
    queryFn: ({ signal }) => searchApi.find(settled, signal),
    enabled: searching,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    gcTime: 60_000,
  });

  const has = (label: string) => label.toLocaleLowerCase().includes(q.toLocaleLowerCase());
  const records: Option[] =
    q.length >= 2
      ? (results.data?.items ?? []).map((r) => ({
          key: `${r.kind}-${r.id}`,
          label: r.title,
          detail: [
            r.done ? (r.kind === 'task' ? 'Done' : 'Not active') : KIND[r.kind].name,
            r.date && formatDateLabel(r.date, { month: 'short', day: 'numeric', year: 'numeric' }),
            r.amount && money(r.amount),
          ]
            .filter(Boolean)
            .join(', '),
          to: r.link,
          Icon: KIND[r.kind].Icon,
          muted: r.done,
        }))
      : [];
  const create: Option[] = CREATE_ENTRIES.filter(
    (e) => can(e.permission) && (!q || has(e.label) || has(`new ${e.label}`)),
  )
    .slice(0, q ? 8 : 4)
    .map((e) => ({
      key: `new-${e.id}`,
      label: `New ${e.label.toLowerCase()}`,
      detail: e.hint,
      to: e.to,
      Icon: e.Icon,
    }));
  const jump: Option[] = pages
    .filter((p) => !q || has(p.label))
    .map((p) => ({ key: `page-${p.id}`, label: p.label, detail: 'Page', to: p.to, Icon: p.Icon }));

  const groups = [
    { title: 'Your records', options: records },
    { title: 'Create', options: create },
    { title: 'Go to', options: jump },
  ].filter((g) => g.options.length > 0);
  const flat = groups.flatMap((g) => g.options);
  const index = Math.min(active, Math.max(0, flat.length - 1));
  const current = flat[index];

  const go = (option: Option) => {
    onClose();
    navigate(option.to);
  };
  const move = (step: number) => {
    if (flat.length === 0) return;
    const next = (index + step + flat.length) % flat.length;
    setActive(next);
    preloadPath(flat[next]!.to);
    list.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <CommandDialogContent title="Find anything" onOpenAutoFocus={undefined}>
      <div className="flex items-center gap-3 border-b border-border px-5">
        <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <input
          // Opened to type in: the field takes focus at once.
          autoFocus
          role="combobox"
          aria-label="Find anything"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={current ? `${listId}-${index}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="Find a task, event, expense or page"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') move(1);
            else if (e.key === 'ArrowUp') move(-1);
            else if (e.key === 'Enter' && current) go(current);
            else return;
            e.preventDefault();
          }}
          className="h-16 min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-muted-foreground/70"
        />
        {results.isFetching && <Spinner label="Looking" />}
      </div>

      <ul
        ref={list}
        id={listId}
        role="listbox"
        aria-label="Matches"
        className="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin]"
      >
        {groups.map((group) => (
          <li key={group.title} role="presentation" className="mb-1">
            <p aria-hidden className="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">
              {group.title}
            </p>
            <ul role="group" aria-label={group.title}>
              {group.options.map((o) => {
                const i = flat.indexOf(o);
                const on = i === index;
                return (
                  <li
                    key={o.key}
                    id={`${listId}-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={on}
                    onPointerMove={() => i !== active && setActive(i)}
                    onClick={() => go(o)}
                    className={cn(
                      'flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-3 py-2',
                      on && 'bg-surface',
                    )}
                  >
                    <o.Icon
                      aria-hidden
                      className={cn(
                        'size-4 shrink-0',
                        on ? 'text-primary' : 'text-muted-foreground',
                      )}
                    />
                    <span
                      className={cn('min-w-0 flex-1 truncate', o.muted && 'text-muted-foreground')}
                    >
                      {o.label}
                    </span>
                    <span className="shrink-0 truncate text-xs text-muted-foreground tabular max-sm:max-w-[40%]">
                      {o.detail}
                    </span>
                    <CornerDownLeft
                      aria-hidden
                      className={cn('size-3.5 shrink-0 text-muted-foreground', !on && 'opacity-0')}
                    />
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>

      <div aria-live="polite" className="px-5 pb-4 text-sm text-muted-foreground empty:hidden">
        {results.isError && searching
          ? `Your records couldn't be searched. ${errorMessage(results.error)}`
          : flat.length === 0 && !results.isFetching
            ? `Nothing matches “${q}”.`
            : null}
      </div>
    </CommandDialogContent>
  );
}
