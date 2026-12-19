import { z } from 'zod';
import { DASHBOARD_WIDGET_IDS, MAX_DASHBOARD_LAYOUT_ITEMS } from '@sls/shared';
import { displayNameSchema } from './auth.js';

export const dashboardLayoutItemSchema = z.object({
  id: z.enum(DASHBOARD_WIDGET_IDS),
  visible: z.boolean(),
  /** V2: the person's own size for the widget; the widget's default when left out. */
  size: z.enum(['sm', 'md', 'lg']).optional(),
});

export const dashboardLayoutSchema = z
  .array(dashboardLayoutItemSchema)
  .min(1, 'Layout cannot be empty')
  .max(MAX_DASHBOARD_LAYOUT_ITEMS, 'Too many widgets')
  .superRefine((items, ctx) => {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      if (seen.has(item.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'id'],
          message: `Duplicate widget: ${item.id}`,
        });
      }
      seen.add(item.id);
    });
  });

export const updateDashboardLayoutSchema = z.object({
  layout: dashboardLayoutSchema,
});

export type UpdateDashboardLayoutInput = z.infer<typeof updateDashboardLayoutSchema>;

export const updateProfileSchema = z
  .object({
    displayName: displayNameSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, 'Nothing to update');

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
