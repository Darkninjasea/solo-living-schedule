import {
  HandCoins,
  HeartHandshake,
  Lightbulb,
  ShieldCheck,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import { DASHBOARD_WIDGETS, type DashboardWidgetId } from '@sls/shared';
import { MODULE_ICONS } from '../../components/module-icons';

/** Widgets use their source module's icon unless they have one of their own. */
const OVERRIDES: Partial<Record<DashboardWidgetId, LucideIcon>> = {
  'account-security': ShieldCheck,
  'smart-suggestions': Lightbulb,
  'daily-summary': Sun,
  'partner-activity': HeartHandshake,
  'shared-expenses': HandCoins,
};

/** Resolved once at module load, so components can look icons up without creating them during render. */
export const WIDGET_ICONS = Object.fromEntries(
  DASHBOARD_WIDGETS.map((w) => [w.id, OVERRIDES[w.id] ?? MODULE_ICONS[w.sourceModule]]),
) as Record<DashboardWidgetId, LucideIcon>;
