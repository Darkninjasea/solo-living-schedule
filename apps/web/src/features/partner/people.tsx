import type { PersonRef } from '@sls/shared';
import { usePersonName } from './usePeople';

const stamp = (iso: string) =>
  new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

/** Who added an item, who changed it last, and who it is for. */
export function PeopleLine({
  item,
}: {
  item: {
    createdBy: PersonRef | null;
    updatedBy: PersonRef | null;
    assignee: PersonRef | null;
    createdAt: string;
    updatedAt: string;
  };
}) {
  const name = usePersonName();
  const added = name(item.createdBy);
  const edited = name(item.updatedBy);
  const forWhom = name(item.assignee);
  const parts: string[] = [];
  if (added) parts.push(`Added by ${added}, ${stamp(item.createdAt)}`);
  if (edited && item.updatedAt !== item.createdAt && item.updatedBy?.id !== item.createdBy?.id) {
    parts.push(`edited by ${edited}, ${stamp(item.updatedAt)}`);
  } else if (edited && item.updatedAt !== item.createdAt) {
    parts.push(`edited ${stamp(item.updatedAt)}`);
  }
  if (parts.length === 0 && !forWhom) return null;
  return (
    <p className="text-sm text-muted-foreground">
      {parts.join('; ')}
      {forWhom && (
        <>
          {parts.length > 0 ? '. ' : ''}For <span className="text-foreground">{forWhom}</span>.
        </>
      )}
    </p>
  );
}
