import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChefHat, Plus } from 'lucide-react';
import type { ShoppingListDTO } from '@sls/shared';
import { Button, Dialog, SegmentedControl, Skeleton } from '@sls/ui';
import { PageHeader } from '../features/finance/finance-ui';
import {
  AdjustDialog,
  CookDialog,
  HistoryDialog,
  InventoryPanel,
  ItemDialog,
  type InventoryDialog,
} from '../features/kitchen/inventory';
import {
  CompleteDialog,
  ListDetail,
  ListPicker,
  NewListDialog,
  refreshGroceries,
} from '../features/kitchen/shopping-lists';
import { errorMessage } from '../services/api';
import { groceriesApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

type Tab = 'lists' | 'inventory';
type DialogState =
  { kind: 'new-list' } | { kind: 'complete'; list: ShoppingListDTO } | InventoryDialog;

export function GroceriesPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('lists');
  const [picked, setPicked] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const lists = useQuery({ queryKey: queryKeys.shoppingLists, queryFn: groceriesApi.lists });

  useEffect(() => {
    document.title = 'Grocery Manager · SOLO LIVING SCHEDULE';
  }, []);

  const all = lists.data?.items ?? [];
  const selected = all.some((l) => l.id === picked) ? picked : (all[0]?.id ?? null);
  const refresh = () => refreshGroceries(qc);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Grocery Manager"
        subtitle="Shopping lists with estimated and actual prices, and what you have at home."
        actions={
          tab === 'lists' ? (
            <Button onClick={() => setDialog({ kind: 'new-list' })}>
              <Plus aria-hidden />
              New list
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => setDialog({ kind: 'cook' })}>
                <ChefHat aria-hidden />
                Cooked a recipe
              </Button>
              <Button onClick={() => setDialog({ kind: 'item', item: null })}>
                <Plus aria-hidden />
                Add item
              </Button>
            </>
          )
        }
      />
      <SegmentedControl
        label="Section"
        value={tab}
        onValueChange={setTab}
        className="self-start"
        options={[
          { value: 'lists', label: 'Shopping lists' },
          { value: 'inventory', label: 'Inventory' },
        ]}
      />

      {tab === 'lists' && (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
          <div className="flex flex-col gap-3">
            {lists.isPending && <Skeleton className="h-32" />}
            {lists.isError && (
              <p className="text-sm text-destructive">{errorMessage(lists.error)}</p>
            )}
            {lists.data && <ListPicker lists={all} selected={selected} onSelect={setPicked} />}
            <p className="text-xs text-muted-foreground">
              To shop for planned meals, open the Meal Planner&apos;s grocery list and make a
              shopping list from it.
            </p>
          </div>
          {selected && (
            <ListDetail
              key={selected}
              listId={selected}
              onComplete={(list) => setDialog({ kind: 'complete', list })}
              onDeleted={() => setPicked(null)}
            />
          )}
        </div>
      )}
      {tab === 'inventory' && <InventoryPanel onDialog={setDialog} />}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        {dialog?.kind === 'new-list' && (
          <NewListDialog
            onClose={() => setDialog(null)}
            onCreated={(id) => {
              setPicked(id);
              refresh();
            }}
          />
        )}
        {dialog?.kind === 'complete' && (
          <CompleteDialog list={dialog.list} onClose={() => setDialog(null)} onDone={refresh} />
        )}
        {dialog?.kind === 'item' && (
          <ItemDialog item={dialog.item} onClose={() => setDialog(null)} onDone={refresh} />
        )}
        {dialog?.kind === 'adjust' && (
          <AdjustDialog item={dialog.item} onClose={() => setDialog(null)} onDone={refresh} />
        )}
        {dialog?.kind === 'history' && (
          <HistoryDialog item={dialog.item} onClose={() => setDialog(null)} />
        )}
        {dialog?.kind === 'cook' && <CookDialog onClose={() => setDialog(null)} onDone={refresh} />}
      </Dialog>
    </div>
  );
}
