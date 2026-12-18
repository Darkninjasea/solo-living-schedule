/** Human-readable descriptions for stored audit actions and devices. */

const ACTION_LABELS: Record<string, string> = {
  'auth.setup.owner_created': 'Owner account created',
  'auth.login.success': 'Signed in',
  'auth.login.failure': 'Failed sign-in attempt',
  'auth.account.locked': 'Account locked after failed attempts',
  'auth.logout': 'Signed out',
  'auth.password.changed': 'Password changed',
  'auth.password.reset_cli': 'Password reset on the server',
  'auth.session.revoked': 'Signed out another device',
  'settings.profile.updated': 'Profile updated',
  'settings.dashboard_layout.updated': 'Dashboard layout changed',
  'settings.dashboard_layout.reset': 'Dashboard layout reset',
  'settings.ai.changed': 'AI features turned on or off',
  'automation.rule.updated': 'Automation changed',
  'assistant.action.confirmed': 'Confirmed a change proposed by the assistant',
  'partner.invitation.created': 'Partner invited',
  'partner.invitation.revoked': 'Partner invitation cancelled',
  'partner.invitation.accepted': 'Joined as partner',
  'partner.access.revoked': 'Partner access removed',
  'partner.permissions.changed': 'Partner permissions changed',
  'schedule.created': 'Added a schedule',
  'schedule.updated': 'Edited a schedule',
  'schedule.moved': 'Moved a schedule',
  'schedule.deleted': 'Deleted a schedule',
  'task.created': 'Added a task',
  'task.updated': 'Edited a task',
  'task.completed': 'Completed a task',
  'task.reopened': 'Reopened a task',
  'task.deleted': 'Deleted a task',
  'reminder.set': 'Changed a reminder',
  'note.created': 'Posted a note',
  'note.updated': 'Updated a note',
  'note.deleted': 'Deleted a note',
  'message.sent': 'Sent a message',
  'finance.transaction.created': 'Recorded a transaction',
  'finance.transaction.updated': 'Edited a transaction',
  'finance.transaction.deleted': 'Deleted a transaction',
};

const FAILURE_REASONS: Record<string, string> = {
  unknown_account: 'unknown email',
  invalid_password: 'wrong password',
  account_locked: 'account was locked',
  access_removed: 'partner access removed',
};

export function describeAction(action: string, metadata: Record<string, unknown> | null): string {
  const label = ACTION_LABELS[action] ?? action;
  const reason =
    typeof metadata?.reason === 'string' ? FAILURE_REASONS[metadata.reason] : undefined;
  if (reason) return `${label} (${reason})`;
  // Shared-workspace actions name what they touched (titles only; never secrets).
  const title = typeof metadata?.title === 'string' ? metadata.title : null;
  const status = typeof metadata?.status === 'string' ? metadata.status.toLowerCase() : null;
  if (title) return `${label}: “${title}”`;
  if (status) return `${label} (marked ${status})`;
  return label;
}

export function isWarningAction(action: string): boolean {
  return action === 'auth.login.failure' || action === 'auth.account.locked';
}

/** Rough browser and OS from a user-agent string. Good enough to recognise your own devices. */
export function describeDevice(userAgent: string | null): string {
  if (!userAgent) return 'Unknown device';
  const ua = userAgent;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Electron\//.test(ua)
          ? 'Desktop app'
          : /Chrome\//.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : null;
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? 'Unknown device';
}
