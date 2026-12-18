import type { Request } from 'express';
import {
  getDefaultDashboardLayout,
  normalizeDashboardLayout,
  type DashboardLayoutItem,
  type SettingsResponse,
} from '@sls/shared';
import type { UpdatePreferencesInput, UpdateProfileInput } from '@sls/validation';
import type { AppContext } from '../../context.ts';
import { Prisma } from '../../lib/prisma.ts';
import { AUDIT_ACTIONS, type AuditService } from '../../services/audit.service.ts';
import { AppError } from '../../utils/errors.ts';

export class SettingsService {
  constructor(
    private readonly ctx: AppContext,
    private readonly audit: AuditService,
  ) {}

  /** Returns the owner's settings row, creating it with defaults if it is missing. */
  private async ensureSettings(userId: string) {
    return this.ctx.prisma.userSettings.upsert({
      where: { userId },
      update: {},
      create: { userId, timezone: this.ctx.config.timezone, currency: this.ctx.config.currency },
    });
  }

  async getSettings(userId: string): Promise<SettingsResponse> {
    const [user, settings] = await Promise.all([
      this.ctx.prisma.user.findUnique({
        where: { id: userId },
        select: { displayName: true, email: true },
      }),
      this.ensureSettings(userId),
    ]);
    if (!user) throw AppError.unauthenticated();
    return {
      profile: { displayName: user.displayName, email: user.email },
      settings: {
        timezone: settings.timezone,
        currency: settings.currency,
        locale: settings.locale,
        weekStartsOn: settings.weekStartsOn === 0 ? 0 : 1,
        dashboardLayout: normalizeDashboardLayout(settings.dashboardLayout),
      },
    };
  }

  async updateProfile(
    userId: string,
    input: UpdateProfileInput,
    req: Request,
  ): Promise<SettingsResponse> {
    if (input.displayName !== undefined) {
      await this.ctx.prisma.user.update({
        where: { id: userId },
        data: { displayName: input.displayName },
      });
      await this.audit.record({
        action: AUDIT_ACTIONS.profileUpdated,
        userId,
        req,
        metadata: { fields: ['displayName'] },
      });
    }
    return this.getSettings(userId);
  }

  async getDashboardLayout(userId: string): Promise<DashboardLayoutItem[]> {
    const settings = await this.ensureSettings(userId);
    return normalizeDashboardLayout(settings.dashboardLayout);
  }

  /** Saves a validated layout. Widgets missing from the input are appended with their defaults. */
  async updateDashboardLayout(
    userId: string,
    layout: DashboardLayoutItem[],
    req: Request,
  ): Promise<DashboardLayoutItem[]> {
    const normalized = normalizeDashboardLayout(layout);
    await this.ensureSettings(userId);
    await this.ctx.prisma.userSettings.update({
      where: { userId },
      data: { dashboardLayout: normalized as unknown as Prisma.InputJsonArray },
    });
    await this.audit.record({
      action: AUDIT_ACTIONS.dashboardLayoutUpdated,
      userId,
      req,
      metadata: { visibleWidgets: normalized.filter((w) => w.visible).length },
    });
    return normalized;
  }

  async resetDashboardLayout(userId: string, req: Request): Promise<DashboardLayoutItem[]> {
    await this.ensureSettings(userId);
    await this.ctx.prisma.userSettings.update({
      where: { userId },
      data: { dashboardLayout: Prisma.DbNull },
    });
    await this.audit.record({ action: AUDIT_ACTIONS.dashboardLayoutReset, userId, req });
    return getDefaultDashboardLayout();
  }

  async updatePreferences(
    userId: string,
    input: UpdatePreferencesInput,
  ): Promise<SettingsResponse> {
    await this.ensureSettings(userId);
    await this.ctx.prisma.userSettings.update({
      where: { userId },
      data: { ...(input.weekStartsOn !== undefined ? { weekStartsOn: input.weekStartsOn } : {}) },
    });
    return this.getSettings(userId);
  }
}
