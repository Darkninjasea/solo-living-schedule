import { useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Pencil, Search, Trash2 } from 'lucide-react';
import {
  INVENTORY_LOCATIONS,
  INVENTORY_LOCATION_LABELS,
  STOCK_REASON_LABELS,
  UNITS,
  todayLocal,
  type InventoryItemDTO,
  type InventoryLocation,
  type UseRecipeResponse,
} from '@sls/shared';
import {
  inventoryAdjustSchema,
  inventoryItemInputSchema,
  inventoryItemPatchSchema,
  useRecipeSchema,
} from '@sls/validation';
import {
  Badge,
  Button,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Input,
  Label,
  SegmentedControl,
  Select,
  Skeleton,
  Spinner,
  toast,
} from '@sls/ui';
import { useFormErrors } from '../../hooks/useFormErrors';
import { errorMessage } from '../../services/api';
import { inventoryApi, recipesApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { dayLabel } from '../finance/finance-ui';
import { OpenFridge } from './OpenFridge';
import { refreshGroceries } from './shopping-lists';

export type InventoryDialog =
  | { kind: 'item'; item: InventoryItemDTO | null }
  | { kind: 'adjust'; item: InventoryItemDTO }
  | { kind: 'history'; item: InventoryItemDTO }
  | { kind: 'cook' };

const amountText = (i: { quantity: string; unit: string | null }) =>
  `${i.quantity}${i.unit ? ` ${i.unit}` : ''}`;

function ExpiryBadge({ item }: { item: InventoryItemDTO }) {
  if (item.expiry === 'EXPIRED') return <Badge variant="destructive">Expired</Badge>;
  if (item.expiry === 'SOON') {
    const d = item.daysToExpiry!;
    return (
      <Badge variant="warning">
        {d === 0 ? 'Expires today' : d === 1 ? 'Expires tomorrow' : `Expires in ${d} days`}
      </Badge>
    );
  }
  return null;
}

export function InventoryPanel({ onDialog }: { onDialog: (d: InventoryDialog) => void }) {
  const qc = useQueryClient();
  const [location, setLocation] = useState<'ALL' | InventoryLocation>('ALL');
  const [q, setQ] = useState('');
  const filters = { location: location === 'ALL' ? undefined : location, q: q.trim() || undefined };
  const stock = useQuery({
    queryKey: queryKeys.inventory(filters),
    queryFn: () => inventoryApi.list(filters),
    placeholderData: keepPreviousData,
  });
  const c = stock.data?.counts;
  const alerts = c
    ? [
        c.lowStock > 0 && `${c.lowStock} running low`,
        c.expiringSoon > 0 && `${c.expiringSoon} expiring soon`,
        c.expired > 0 && `${c.expired} expired`,
      ].filter(Boolean)
    : [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          label="Where"
          value={location}
          onValueChange={setLocation}
          options={[
            { value: 'ALL', label: 'All' },
            ...INVENTORY_LOCATIONS.map((l) => ({
              value: l,
              label: l === 'HOUSEHOLD' ? 'Household' : INVENTORY_LOCATION_LABELS[l],
            })),
          ]}
        />
        <div className="relative min-w-48 flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="Search inventory"
            placeholder="Search"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>
      {alerts.length > 0 && (
        <p className="text-sm" role="status">
          <span className="font-medium">Check your stock:</span> {alerts.join(', ')}.
        </p>
      )}
      {stock.isPending && <Skeleton className="h-48" />}
      {stock.isError && <p className="text-sm text-destructive">{errorMessage(stock.error)}</p>}
      {stock.data && stock.data.items.length === 0 && (
        <p className="glass rounded-panel p-5 text-sm text-muted-foreground">
          {q || location !== 'ALL'
            ? 'Nothing here.'
            : 'Nothing in stock yet. Add what you have, or confirm a shopping trip to fill it in.'}
        </p>
      )}
      {stock.data && stock.data.items.length > 0 && (
        <OpenFridge
          items={stock.data.items}
          onOpen={(item) => onDialog({ kind: 'adjust', item })}
        />
      )}
      {stock.data && stock.data.items.length > 0 && (
        <ul
          className="glass flex flex-col divide-y divide-border rounded-panel px-5"
          aria-label="Inventory"
        >
          {stock.data.items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{i.name}</p>
                <p className="text-xs text-muted-foreground">
                  {INVENTORY_LOCATION_LABELS[i.location]}
                  {i.expiresOn && `, best before ${dayLabel(i.expiresOn)}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {i.lowStock && <Badge variant="warning">Running low</Badge>}
                <ExpiryBadge item={i} />
              </div>
              <span className="w-24 text-right text-sm tabular">{amountText(i)}</span>
              <div className="flex">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onDialog({ kind: 'adjust', item: i })}
                >
                  Use or add
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`History of ${i.name}`}
                  onClick={() => onDialog({ kind: 'history', item: i })}
                >
                  <History aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${i.name}`}
                  onClick={() => onDialog({ kind: 'item', item: i })}
                >
                  <Pencil aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${i.name}`}
                  onClick={async () => {
                    try {
                      await inventoryApi.remove(i.id);
                      toast.success(`${i.name} removed`);
                      refreshGroceries(qc);
                    } catch (err) {
                      toast.error(errorMessage(err));
                    }
                  }}
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ItemDialog({
  item,
  onClose,
  onDone,
}: {
  item: InventoryItemDTO | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: item?.name ?? '',
    location: item?.location ?? ('PANTRY' as InventoryLocation),
    quantity: item?.quantity ?? '',
    unit: item?.unit ?? '',
    lowStockAt: item?.lowStockAt ?? '',
    expiresOn: item?.expiresOn ?? '',
    notes: item?.notes ?? '',
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const values = {
      name: form.name,
      location: form.location,
      quantity: form.quantity,
      unit: form.unit || null,
      lowStockAt: form.lowStockAt.trim() || null,
      expiresOn: form.expiresOn || null,
      notes: form.notes,
    };
    setSaving(true);
    try {
      if (item) {
        const patch = validate(inventoryItemPatchSchema, values);
        if (!patch) return;
        await inventoryApi.update(item.id, patch);
        toast.success('Item updated');
      } else {
        const input = validate(inventoryItemInputSchema, values);
        if (!input) return;
        await inventoryApi.create(input);
        toast.success(`${input.name} added`);
      }
      onDone();
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <DialogContent title={item ? `Edit ${item.name}` : 'Add to inventory'} size="md">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="stock-name"
              label="Item"
              placeholder="Cooking oil"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              error={errors.name}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="stock-location">Kept in</Label>
              <Select
                id="stock-location"
                value={form.location}
                onChange={(e) => set('location', e.target.value as InventoryLocation)}
              >
                {INVENTORY_LOCATIONS.map((l) => (
                  <option key={l} value={l}>
                    {INVENTORY_LOCATION_LABELS[l]}
                  </option>
                ))}
              </Select>
            </div>
            <Field
              id="stock-quantity"
              label="Quantity"
              inputMode="decimal"
              value={form.quantity}
              onChange={(e) => set('quantity', e.target.value)}
              error={errors.quantity}
              hint={item ? 'Changing it is recorded as a correction' : undefined}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="stock-unit">Unit</Label>
              <Select
                id="stock-unit"
                value={form.unit}
                onChange={(e) => set('unit', e.target.value)}
              >
                <option value="">None</option>
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </Select>
            </div>
            <Field
              id="stock-low"
              label="Warn when at or below (optional)"
              inputMode="decimal"
              value={form.lowStockAt}
              onChange={(e) => set('lowStockAt', e.target.value)}
              error={errors.lowStockAt}
            />
            <Field
              id="stock-expiry"
              type="date"
              label="Best before (optional)"
              value={form.expiresOn}
              onChange={(e) => set('expiresOn', e.target.value)}
              error={errors.expiresOn}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Recipes use stock with the same name and unit. Units are never converted, so keep them
            consistent (for example rice in kg everywhere).
          </p>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            {item ? 'Save item' : 'Add item'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

export function AdjustDialog({
  item,
  onClose,
  onDone,
}: {
  item: InventoryItemDTO;
  onClose: () => void;
  onDone: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [reason, setReason] = useState<'USED' | 'DISCARDED' | 'ADDED'>('USED');
  const [quantity, setQuantity] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(inventoryAdjustSchema, { reason, quantity, date: todayLocal() });
    if (!input) return;
    setSaving(true);
    try {
      const res = await inventoryApi.adjust(item.id, input);
      toast.success(`${item.name}: ${amountText(res.item)} left`);
      onDone();
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <DialogContent title={item.name} size="sm">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">In stock: {amountText(item)}</p>
          <SegmentedControl
            label="What happened"
            value={reason}
            onValueChange={setReason}
            options={[
              { value: 'USED', label: 'Used' },
              { value: 'DISCARDED', label: 'Threw away' },
              { value: 'ADDED', label: 'Added' },
            ]}
          />
          <Field
            id="adjust-quantity"
            label={`How much${item.unit ? ` (${item.unit})` : ''}`}
            inputMode="decimal"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            error={errors.quantity}
          />
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            Save
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

export function HistoryDialog({ item, onClose }: { item: InventoryItemDTO; onClose: () => void }) {
  const usage = useQuery({
    queryKey: queryKeys.inventoryUsage(item.id),
    queryFn: () => inventoryApi.usage(item.id),
  });
  return (
    <DialogContent title={`${item.name}: history`} size="md">
      <DialogBody>
        {usage.isPending && <Skeleton className="h-24" />}
        {usage.data && usage.data.items.length === 0 && (
          <p className="text-sm text-muted-foreground">No changes recorded.</p>
        )}
        {usage.data && usage.data.items.length > 0 && (
          <ul className="flex flex-col divide-y divide-border text-sm">
            {usage.data.items.map((u) => (
              <li key={u.id} className="flex items-center gap-3 py-2">
                <span className="w-20 shrink-0 text-muted-foreground">{dayLabel(u.date)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {STOCK_REASON_LABELS[u.reason]}
                  {u.note && <span className="text-muted-foreground">, {u.note}</span>}
                </span>
                <span className="tabular">
                  {u.change.startsWith('-') ? '−' + u.change.slice(1) : `+${u.change}`}
                  {item.unit && ` ${item.unit}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Done
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

/** Takes a cooked recipe's ingredients out of stock and says what was missing. */
export function CookDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { errors, validate, fromServer } = useFormErrors();
  const recipes = useQuery({ queryKey: queryKeys.recipes({}), queryFn: () => recipesApi.list({}) });
  const [recipeId, setRecipeId] = useState('');
  const [servings, setServings] = useState('');
  const [result, setResult] = useState<UseRecipeResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const recipe = recipes.data?.items.find((r) => r.id === recipeId);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(useRecipeSchema, {
      recipeId,
      servings: servings || String(recipe?.servings ?? ''),
      date: todayLocal(),
    });
    if (!input) return;
    setSaving(true);
    try {
      setResult(await inventoryApi.useRecipe(input));
      onDone();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <DialogContent title="Take a cooked recipe out of stock" size="md">
      {result ? (
        <>
          <DialogBody className="flex flex-col gap-3 text-sm">
            {result.used.length > 0 ? (
              <>
                <p className="font-medium">Taken out of stock</p>
                <ul className="flex flex-col gap-1">
                  {result.used.map((u) => (
                    <li key={u.itemId}>
                      {u.name}: {u.quantity}
                      {u.unit && ` ${u.unit}`}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>Nothing matched your stock.</p>
            )}
            {result.missing.length > 0 && (
              <>
                <p className="font-medium">Not in stock, or not enough</p>
                <ul className="flex flex-col gap-1 text-muted-foreground">
                  {result.missing.map((m) => (
                    <li key={`${m.name}|${m.unit ?? ''}`}>
                      {m.name}: {m.short} {m.unit ?? ''} short
                    </li>
                  ))}
                </ul>
              </>
            )}
          </DialogBody>
          <DialogFooter>
            <Button onClick={onClose}>Done</Button>
          </DialogFooter>
        </>
      ) : (
        <form onSubmit={submit} noValidate className="contents">
          <DialogBody className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="cook-recipe">Recipe</Label>
              <Select
                id="cook-recipe"
                value={recipeId}
                onChange={(e) => setRecipeId(e.target.value)}
              >
                <option value="">Choose a recipe</option>
                {recipes.data?.items.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
              {errors.recipeId && <p className="text-sm text-destructive">{errors.recipeId}</p>}
            </div>
            <Field
              id="cook-servings"
              label="Servings cooked"
              inputMode="decimal"
              placeholder={recipe ? String(recipe.servings) : undefined}
              value={servings}
              onChange={(e) => setServings(e.target.value)}
              error={errors.servings}
            />
            <p className="text-xs text-muted-foreground">
              Ingredients are matched to stock by name and unit. &quot;To taste&quot; ingredients
              are skipped.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Spinner label="Saving" />}
              Take out of stock
            </Button>
          </DialogFooter>
        </form>
      )}
    </DialogContent>
  );
}
