import { useState, type ChangeEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Camera, Trash2 } from 'lucide-react';
import { MEAL_SLOTS, MEAL_SLOT_LABELS, type MealSlot } from '@sls/shared';
import type { FoodPhotoItem } from '@sls/validation';
import {
  Badge,
  Button,
  DialogBody,
  DialogContent,
  DialogFooter,
  Input,
  Label,
  SegmentedControl,
  Spinner,
  toast,
} from '@sls/ui';
import { errorMessage } from '../../services/api';
import { cookingApi, type FoodPhotoAnalysisDTO } from '../../services/endpoints';
import { IS_CLAUDE } from '../../services/platform';
import { AiNotice, AiTag } from './ai-ui';
import { aiReady, useAiStatus } from './ai-status';

const MAX_SIDE = 1280;

/** Shrinks a photo to at most 1280 px on its longest side, as base64 JPEG without the prefix. */
async function preparePhoto(file: File): Promise<{ image: string; mediaType: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return { image: dataUrl.slice(dataUrl.indexOf(',') + 1), mediaType: 'image/jpeg' };
}

const NUMBER_FIELDS = [
  { key: 'kcal', label: 'kcal', step: '1' },
  { key: 'protein', label: 'Protein g', step: '0.1' },
  { key: 'carbs', label: 'Carbs g', step: '0.1' },
  { key: 'fat', label: 'Fat g', step: '0.1' },
] as const;

export function PhotoEstimateDialog({
  date,
  defaultMeal,
  onDone,
}: {
  date: string;
  defaultMeal: MealSlot;
  onDone: (logged: number) => void;
}) {
  const status = useAiStatus();
  const ready = aiReady(status.data) && status.data?.images;
  const [meal, setMeal] = useState<MealSlot>(defaultMeal);
  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<FoodPhotoAnalysisDTO | null>(null);
  const [items, setItems] = useState<FoodPhotoItem[]>([]);

  const analyze = useMutation({
    mutationFn: async () => cookingApi.analyzePhoto({ meal, ...(await preparePhoto(file!)) }),
    onSuccess: (res) => {
      setAnalysis(res.analysis);
      setItems(res.analysis.items);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const confirm = useMutation({
    mutationFn: () =>
      cookingApi.confirmPhoto(analysis!.id, {
        date,
        meal,
        items: items.map((i) => ({ name: i.name.trim(), nutrition: i.nutrition })),
      }),
    onSuccess: (res) => {
      toast.success(`Logged ${res.logged} ${res.logged === 1 ? 'item' : 'items'} as estimates`);
      onDone(res.logged);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const discard = useMutation({
    mutationFn: () => cookingApi.discardPhoto(analysis!.id),
    onSuccess: () => onDone(0),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null;
    if (f && !['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) {
      toast.error('Use a JPEG, PNG or WebP photo');
      return;
    }
    setFile(f);
  };
  const edit = (i: number, patch: Partial<FoodPhotoItem['nutrition']> | { name: string }) =>
    setItems((list) =>
      list.map((item, n) =>
        n !== i
          ? item
          : 'name' in patch
            ? { ...item, name: patch.name }
            : { ...item, nutrition: { ...item.nutrition, ...patch } },
      ),
    );

  return (
    <DialogContent title="Estimate from a photo" size="lg">
      {!analysis ? (
        <>
          <DialogBody className="flex flex-col gap-4">
            <AiNotice status={status.data} feature="photo estimates" />
            {status.data && aiReady(status.data) && !status.data.images && (
              <p className="text-sm text-muted-foreground">This AI can't read photos here.</p>
            )}
            <SegmentedControl
              label="Meal"
              value={meal}
              onValueChange={setMeal}
              options={MEAL_SLOTS.map((m) => ({ value: m, label: MEAL_SLOT_LABELS[m] }))}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="photo-file">Photo of the food</Label>
              <Input
                id="photo-file"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={pick}
              />
            </div>
            <p className="text-sm text-muted-foreground">
              The photo is sent to {IS_CLAUDE ? 'Claude' : 'the AI'} for an estimate and is not
              stored. You check and edit every item before anything is logged.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button
              onClick={() => analyze.mutate()}
              disabled={!ready || !file || analyze.isPending}
            >
              {analyze.isPending ? (
                <Spinner className="size-4" label="Estimating" />
              ) : (
                <Camera className="size-4" />
              )}
              Estimate
            </Button>
          </DialogFooter>
        </>
      ) : (
        <>
          <DialogBody className="flex flex-col gap-4">
            <AiTag>AI estimate · check before logging</AiTag>
            <p className="text-sm text-muted-foreground">
              Portions are hard to judge from a photo, and oil, sauce and sugar are often hidden.
              Change anything that looks wrong.
            </p>
            {analysis.notes && <p className="text-sm">{analysis.notes}</p>}
            {items.length === 0 && (
              <p className="text-sm text-muted-foreground">No food items to log.</p>
            )}
            <ul className="flex flex-col gap-3">
              {items.map((item, i) => (
                <li key={i} className="rounded-xl border border-border/70 p-3">
                  <div className="flex items-center gap-2">
                    <label className="sr-only" htmlFor={`item-${i}`}>
                      Item name
                    </label>
                    <Input
                      id={`item-${i}`}
                      value={item.name}
                      maxLength={100}
                      onChange={(e) => edit(i, { name: e.target.value })}
                    />
                    <Badge
                      variant={
                        item.confidence === 'high'
                          ? 'success'
                          : item.confidence === 'medium'
                            ? 'default'
                            : 'warning'
                      }
                    >
                      {item.confidence} confidence
                    </Badge>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${item.name}`}
                      onClick={() => setItems((list) => list.filter((_, n) => n !== i))}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.portion}
                    {item.grams ? ` · about ${item.grams} g` : ''}
                  </p>
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    {NUMBER_FIELDS.map((f) => (
                      <div key={f.key} className="flex flex-col gap-1">
                        <Label htmlFor={`item-${i}-${f.key}`} className="text-xs">
                          {f.label}
                        </Label>
                        <Input
                          id={`item-${i}-${f.key}`}
                          type="number"
                          min={0}
                          step={f.step}
                          value={item.nutrition[f.key]}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            edit(i, {
                              [f.key]: f.key === 'kcal' ? Math.round(v) : Math.round(v * 10) / 10,
                            });
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </DialogBody>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => discard.mutate()}
              disabled={discard.isPending || confirm.isPending}
            >
              Discard
            </Button>
            <Button
              onClick={() => confirm.mutate()}
              disabled={
                items.length === 0 || items.some((i) => !i.name.trim()) || confirm.isPending
              }
            >
              Log {items.length} {items.length === 1 ? 'item' : 'items'}
            </Button>
          </DialogFooter>
        </>
      )}
    </DialogContent>
  );
}
