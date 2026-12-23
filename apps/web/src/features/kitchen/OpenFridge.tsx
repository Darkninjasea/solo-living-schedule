import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Apple,
  Beef,
  CakeSlice,
  Carrot,
  Citrus,
  CookingPot,
  CupSoda,
  Egg,
  Fish,
  Milk,
  Package,
  Snowflake,
  SprayCan,
  Wheat,
  type LucideIcon,
} from 'lucide-react';
import {
  INVENTORY_LOCATION_LABELS,
  type InventoryItemDTO,
  type InventoryLocation,
} from '@sls/shared';
import type { ShoppingItemInput } from '@sls/validation';
import { Spinner, cn, toast } from '@sls/ui';
import { errorMessage } from '../../services/api';
import { groceriesApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { foodKind, type FoodKind } from './food-kind';
import { refreshGroceries } from './shopping-lists';

const ICONS: Record<FoodKind, LucideIcon> = {
  egg: Egg,
  milk: Milk,
  fish: Fish,
  meat: Beef,
  vegetable: Carrot,
  fruit: Apple,
  citrus: Citrus,
  grain: Wheat,
  drink: CupSoda,
  sweet: CakeSlice,
  cooked: CookingPot,
  cleaning: SprayCan,
  other: Package,
};
/** Top to bottom, as in a kitchen. */
const SHELVES: readonly InventoryLocation[] = ['FREEZER', 'FRIDGE', 'PANTRY', 'HOUSEHOLD'];
/** A shelf stays readable; the full list is right below. */
const PER_SHELF = 12;

/**
 * What you have, on its shelves. Things running low fade, and one tap puts them on the shopping
 * list you are still filling (or a new one). Anything else opens its stock to use or add.
 */
export function OpenFridge({
  items,
  onOpen,
}: {
  items: InventoryItemDTO[];
  onOpen: (item: InventoryItemDTO) => void;
}) {
  const qc = useQueryClient();
  const low = items.filter((i) => i.lowStock);
  const lists = useQuery({
    queryKey: queryKeys.shoppingLists,
    queryFn: groceriesApi.lists,
    enabled: low.length > 0,
  });
  const openList = lists.data?.items.find((l) => l.completedAt === null) ?? null;
  const detail = useQuery({
    queryKey: queryKeys.shoppingList(openList?.id ?? ''),
    queryFn: () => groceriesApi.list(openList!.id),
    enabled: openList !== null,
  });
  const listed = new Set(detail.data?.items.map((i) => i.name.trim().toLocaleLowerCase()));
  // One at a time: two quick taps must not add twice, or start two lists.
  const busy = useRef(false);
  const [adding, setAdding] = useState<string | null>(null);
  const ready = lists.data !== undefined && (openList === null || detail.data !== undefined);

  const addToList = async (item: InventoryItemDTO) => {
    if (busy.current || !ready) return;
    busy.current = true;
    setAdding(item.id);
    try {
      const wanted: ShoppingItemInput = {
        name: item.name,
        quantity: null,
        unit: item.unit as ShoppingItemInput['unit'],
        estimatedPrice: null,
        location: item.location,
        note: null,
      };
      let list = openList;
      if (list) await groceriesApi.addItem(list.id, wanted);
      else list = (await groceriesApi.create({ name: 'Groceries', items: [wanted] })).list;
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.shoppingLists }),
        qc.invalidateQueries({ queryKey: queryKeys.shoppingList(list.id) }),
      ]);
      refreshGroceries(qc);
      toast.success(`${item.name} is on “${list.name}”`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      busy.current = false;
      setAdding(null);
    }
  };

  return (
    <section
      aria-label="Your kitchen shelves"
      data-testid="open-fridge"
      className="holo rounded-shell p-3 sm:p-4"
    >
      <div className="overflow-hidden rounded-[1.4rem] border border-ice/25 bg-[linear-gradient(180deg,rgb(190_246_255/0.2),rgb(120_200_255/0.07)_45%,rgb(49_139_255/0.05))] shadow-[inset_0_0_60px_rgb(166_244_255/0.12)]">
        <div
          aria-hidden
          className="mx-auto h-2 w-28 rounded-b-lg bg-[#f2fdff] shadow-[0_0_44px_14px_rgb(200_246_255/0.45)]"
        />
        {SHELVES.map((location) => {
          const here = items.filter((i) => i.location === location);
          if (here.length === 0) return null;
          return (
            <div key={location} className="border-b-4 border-ice/20 px-3 pt-3 pb-2 last:border-b-0">
              <h3 className="flex items-center gap-1.5 text-xs text-ice">
                {location === 'FREEZER' && <Snowflake aria-hidden className="size-3.5" />}
                {INVENTORY_LOCATION_LABELS[location]}
              </h3>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,6rem))] items-start gap-1">
                {here.slice(0, PER_SHELF).map((item) => {
                  const Icon = ICONS[foodKind(item.name, location)];
                  const onList = item.lowStock && listed.has(item.name.trim().toLocaleLowerCase());
                  const note = !item.lowStock ? null : onList ? 'On your list' : 'Tap to buy';
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-label={
                          !item.lowStock
                            ? `${item.name}, use or add`
                            : onList
                              ? `${item.name}, low and on your list`
                              : `Add ${item.name} to your shopping list, running low`
                        }
                        disabled={adding !== null}
                        onClick={() =>
                          item.lowStock && !onList ? void addToList(item) : onOpen(item)
                        }
                        className="group flex w-full cursor-pointer flex-col items-center gap-1.5 rounded-control px-1 pt-3 pb-2 text-center hover:bg-ice/8"
                      >
                        <span
                          className={cn(
                            'grid h-11 place-items-center transition-[opacity,transform] duration-(--duration-base) group-hover:-translate-y-1',
                            item.lowStock && !onList && 'opacity-35',
                          )}
                        >
                          {adding === item.id ? (
                            <Spinner label={`Adding ${item.name}`} />
                          ) : (
                            <Icon
                              aria-hidden
                              strokeWidth={1.4}
                              className="size-10 fill-ice/15 text-ice drop-shadow-[0_0_12px_rgb(166_244_255/0.45)]"
                            />
                          )}
                        </span>
                        <span className="w-full truncate text-xs font-medium">{item.name}</span>
                        {note && (
                          <span className={cn('text-xs', onList ? 'text-success' : 'text-warning')}>
                            {note}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
                {here.length > PER_SHELF && (
                  <li className="self-center px-3 text-xs text-muted-foreground">
                    and {here.length - PER_SHELF} more below
                  </li>
                )}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
