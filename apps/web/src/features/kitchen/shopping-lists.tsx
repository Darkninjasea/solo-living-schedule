import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Trash2 } from 'lucide-react';
import {
  INVENTORY_LOCATIONS,
  INVENTORY_LOCATION_LABELS,
  UNITS,
  todayLocal,
  type InventoryLocation,
  type ShoppingItemDTO,
  type ShoppingListDTO,
} from '@sls/shared';
import {
  completeListSchema,
  shoppingItemInputSchema,
  shoppingListInputSchema,
} from '@sls/validation';
import {
  Badge,
  Button,
  Checkbox,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Input,
  Label,
  Select,
  Skeleton,
  Spinner,
  Switch,
  cn,
  toast,
} from '@sls/ui';
import { useFormErrors } from '../../hooks/useFormErrors';
import { errorMessage } from '../../services/api';
import { groceriesApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { peso, useFinanceOptions } from '../finance/finance-ui';
import { useAccess } from '../../hooks/useAccess';

export function refreshGroceries(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: queryKeys.groceriesAll });
  void qc.invalidateQueries({ queryKey: queryKeys.inventoryAll });
  void qc.invalidateQueries({ queryKey: queryKeys.financeAll });
  void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
}

/** The lists, open ones first. */
export function ListPicker({
  lists,
  selected,
  onSelect,
}: {
  lists: ShoppingListDTO[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  if (lists.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No shopping lists yet. Start one, or make one from your meal plan.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-1.5" aria-label="Shopping lists">
      {lists.map((l) => (
        <li key={l.id}>
          <button
            type="button"
            aria-current={l.id === selected ? 'true' : undefined}
            onClick={() => onSelect(l.id)}
            className={cn(
              'flex w-full flex-col gap-0.5 rounded-control border px-3 py-2 text-left text-sm',
              l.id === selected
                ? 'border-primary/60 bg-primary/10'
                : 'border-transparent hover:bg-surface',
            )}
          >
            <span className="flex w-full items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium">{l.name}</span>
              {l.completedAt && <Badge variant="success">Done</Badge>}
            </span>
            <span className="text-xs text-muted-foreground tabular">
              {l.purchasedCount} of {l.itemCount} bought
              {l.completedAt
                ? `, paid ${peso(l.actualTotal)}`
                : `, about ${peso(l.estimatedTotal)}`}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ListDetail({
  listId,
  onComplete,
  onDeleted,
}: {
  listId: string;
  onComplete: (list: ShoppingListDTO) => void;
  onDeleted: () => void;
}) {
  const qc = useQueryClient();
  const detail = useQuery({
    queryKey: queryKeys.shoppingList(listId),
    queryFn: () => groceriesApi.list(listId),
  });
  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      refreshGroceries(qc);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  if (detail.isPending) return <Skeleton className="h-64" />;
  if (detail.isError)
    return <p className="text-sm text-destructive">{errorMessage(detail.error)}</p>;
  const { list, items } = detail.data;
  const done = list.completedAt !== null;
  return (
    <section className="glass flex flex-col gap-4 rounded-panel p-5" aria-label={list.name}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">{list.name}</h2>
          {list.notes && <p className="text-sm text-muted-foreground">{list.notes}</p>}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            run(async () => {
              await groceriesApi.removeList(list.id);
              toast.success('List deleted');
              onDeleted();
            })
          }
        >
          <Trash2 aria-hidden />
          Delete list
        </Button>
      </header>

      {done && (
        <p className="rounded-control bg-success/10 px-3 py-2 text-sm text-success">
          Purchase confirmed.{' '}
          {list.transactionId
            ? 'The amount you paid is in Finance under Groceries.'
            : 'No spending was recorded.'}
        </p>
      )}

      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No items yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border" aria-label="Items">
          {items.map((i) => (
            <ItemRow key={i.id} item={i} done={done} run={run} />
          ))}
        </ul>
      )}

      {!done && <AddItemForm listId={list.id} onAdded={() => refreshGroceries(qc)} />}

      <dl className="grid grid-cols-2 gap-3 border-t border-border pt-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-muted-foreground">Estimated</dt>
          <dd className="font-medium tabular">{peso(list.estimatedTotal)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Paid for ticked items</dt>
          <dd className="font-medium tabular">{peso(list.actualTotal)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Bought</dt>
          <dd className="font-medium tabular">
            {list.purchasedCount} of {list.itemCount}
          </dd>
        </div>
      </dl>
      {!done && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Estimated prices are never spending. Nothing reaches Finance until you confirm the
            purchase.
          </p>
          <Button disabled={list.purchasedCount === 0} onClick={() => onComplete(list)}>
            <Check aria-hidden />
            Confirm purchase
          </Button>
        </div>
      )}
    </section>
  );
}

function ItemRow({
  item,
  done,
  run,
}: {
  item: ShoppingItemDTO;
  done: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
}) {
  const [price, setPrice] = useState(item.actualPrice ?? '');
  const amount = item.quantity ? `${item.quantity}${item.unit ? ` ${item.unit}` : ''}` : null;
  const savePrice = () => {
    const value = price.trim();
    if ((value || null) === item.actualPrice) return;
    void run(() => groceriesApi.updateItem(item.id, { actualPrice: value || null }));
  };
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5">
      <Checkbox
        checked={item.purchased}
        disabled={done}
        aria-label={`Bought ${item.name}`}
        onCheckedChange={(v) =>
          run(() => groceriesApi.updateItem(item.id, { purchased: v === true }))
        }
      />
      <div className="min-w-0 flex-1">
        <p
          className={cn('truncate text-sm font-medium', item.purchased && 'text-muted-foreground')}
        >
          {item.name}
        </p>
        <p className="truncate text-xs text-muted-foreground tabular">
          {[
            amount,
            INVENTORY_LOCATION_LABELS[item.location],
            item.estimatedPrice && `about ${peso(item.estimatedPrice)}`,
            item.note,
          ]
            .filter(Boolean)
            .join(', ')}
        </p>
      </div>
      {item.purchased && (
        <Input
          aria-label={`Price paid for ${item.name}`}
          placeholder="Paid"
          inputMode="decimal"
          className="w-28"
          value={price}
          disabled={done}
          onChange={(e) => setPrice(e.target.value)}
          onBlur={savePrice}
          onKeyDown={(e) => e.key === 'Enter' && savePrice()}
        />
      )}
      {!done && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${item.name}`}
          onClick={() => run(() => groceriesApi.removeItem(item.id))}
        >
          <Trash2 aria-hidden />
        </Button>
      )}
    </li>
  );
}

function AddItemForm({ listId, onAdded }: { listId: string; onAdded: () => void }) {
  const { errors, validate, fromServer } = useFormErrors();
  const empty = {
    name: '',
    quantity: '',
    unit: '',
    estimatedPrice: '',
    location: 'PANTRY' as InventoryLocation,
  };
  const [form, setForm] = useState(empty);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(shoppingItemInputSchema, {
      name: form.name,
      quantity: form.quantity.trim() || null,
      unit: form.unit || null,
      estimatedPrice: form.estimatedPrice.trim() || null,
      location: form.location,
    });
    if (!input) return;
    try {
      await groceriesApi.addItem(listId, input);
      setForm({ ...empty, location: form.location });
      onAdded();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    }
  };
  return (
    <form
      onSubmit={submit}
      noValidate
      className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_1.3fr_auto] sm:items-end"
    >
      <Field
        id="item-name"
        className="col-span-2 sm:col-span-1"
        label="Item"
        placeholder="Eggs"
        value={form.name}
        onChange={(e) => setForm({ ...form, name: e.target.value })}
        error={errors.name}
      />
      <Field
        id="item-qty"
        label="Quantity"
        inputMode="decimal"
        value={form.quantity}
        onChange={(e) => setForm({ ...form, quantity: e.target.value })}
        error={errors.quantity}
      />
      <div className="flex flex-col gap-2">
        <Label htmlFor="item-unit">Unit</Label>
        <Select
          id="item-unit"
          value={form.unit}
          onChange={(e) => setForm({ ...form, unit: e.target.value })}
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
        id="item-price"
        label="Estimated ₱"
        inputMode="decimal"
        value={form.estimatedPrice}
        onChange={(e) => setForm({ ...form, estimatedPrice: e.target.value })}
        error={errors.estimatedPrice}
      />
      <div className="flex flex-col gap-2">
        <Label htmlFor="item-location">Goes in</Label>
        <Select
          id="item-location"
          value={form.location}
          onChange={(e) => setForm({ ...form, location: e.target.value as InventoryLocation })}
        >
          {INVENTORY_LOCATIONS.map((l) => (
            <option key={l} value={l}>
              {INVENTORY_LOCATION_LABELS[l]}
            </option>
          ))}
        </Select>
      </div>
      <Button type="submit" variant="outline" className="col-span-2 sm:col-span-1">
        <Plus aria-hidden />
        Add item
      </Button>
    </form>
  );
}

export function NewListDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(shoppingListInputSchema, { name, items: [] });
    if (!input) return;
    setSaving(true);
    try {
      const { list } = await groceriesApi.create(input);
      onCreated(list.id);
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <DialogContent title="New shopping list" size="sm">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody>
          <Field
            id="list-name"
            label="Name"
            placeholder="Saturday market"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            Create list
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

export function CompleteDialog({
  list,
  onClose,
  onDone,
}: {
  list: ShoppingListDTO;
  onClose: () => void;
  onDone: () => void;
}) {
  // V2: a partner records the spending only with "Manage finances".
  const mayRecord = useAccess().can('finance.manage');
  const options = useFinanceOptions(mayRecord);
  const { errors, validate, fromServer } = useFormErrors();
  const [form, setForm] = useState({
    date: todayLocal(),
    recordExpense: mayRecord,
    amount: list.actualTotal === '0.00' ? '' : list.actualTotal,
    paymentMethodId: '',
    addToInventory: true,
  });
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(completeListSchema, {
      date: form.date,
      recordExpense: form.recordExpense,
      amount: form.recordExpense ? form.amount.trim() || null : null,
      paymentMethodId: form.recordExpense ? form.paymentMethodId || null : null,
      addToInventory: form.addToInventory,
    });
    if (!input) return;
    setSaving(true);
    try {
      const res = await groceriesApi.complete(list.id, input);
      toast.success(
        [
          'Purchase confirmed',
          res.transaction && `${peso(res.transaction.amount)} recorded in Finance`,
          res.inventoryUpdated > 0 && `${res.inventoryUpdated} added to inventory`,
        ]
          .filter(Boolean)
          .join('. '),
      );
      onDone();
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <DialogContent title="Confirm purchase" size="md">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            {list.purchasedCount} of {list.itemCount} items ticked as bought. This can only be done
            once; the list can't be changed afterwards.
          </p>
          <Field
            id="complete-date"
            type="date"
            label="Date bought"
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
            error={errors.date}
          />
          {mayRecord ? (
            <label className="flex items-center gap-3 text-sm">
              <Switch
                checked={form.recordExpense}
                onCheckedChange={(v) => setForm({ ...form, recordExpense: v })}
              />
              Record the spending in Finance
            </label>
          ) : (
            <p className="text-sm text-muted-foreground">
              Recording the spending in Finance needs the “Manage finances” permission.
            </p>
          )}
          {form.recordExpense && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                id="complete-amount"
                label="Amount paid (₱)"
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                error={errors.amount}
                hint="The receipt total, or the sum of the prices you entered"
              />
              <div className="flex flex-col gap-2">
                <Label htmlFor="complete-method">Paid with</Label>
                <Select
                  id="complete-method"
                  value={form.paymentMethodId}
                  onChange={(e) => setForm({ ...form, paymentMethodId: e.target.value })}
                >
                  <option value="">Not specified</option>
                  {options.data?.paymentMethods.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          )}
          <label className="flex items-center gap-3 text-sm">
            <Switch
              checked={form.addToInventory}
              onCheckedChange={(v) => setForm({ ...form, addToInventory: v })}
            />
            Add bought items with a quantity to inventory
          </label>
          {errors.items && <p className="text-sm text-destructive">{errors.items}</p>}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            Confirm purchase
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
