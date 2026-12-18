/**
 * Owner password reset for a single-owner installation (there is no email-based reset).
 * Requires shell access to the machine running the server — that is the security boundary.
 *
 *   npm run owner:reset-password
 *
 * Sets a new password, unlocks the account, and signs out every session.
 */
import readline from 'node:readline';
import { passwordSchema } from '@sls/validation';
import { loadConfig } from '../config/env.ts';
import { createPrismaClient } from '../lib/prisma.ts';
import { AUDIT_ACTIONS } from '../services/audit.service.ts';
import { hashPassword } from '../services/password.service.ts';

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    const writable = rl as unknown as { _writeToOutput: (text: string) => void };
    let muted = false;
    writable._writeToOutput = (text: string) => {
      if (!muted) process.stdout.write(text);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
  });
}

async function main() {
  const config = loadConfig();
  const prisma = createPrismaClient(config.databaseUrl);

  try {
    const owner = await prisma.user.findFirst({ where: { isOwner: true } });
    if (!owner) {
      console.error('No owner account exists yet. Open the app to create one.');
      process.exitCode = 1;
      return;
    }

    console.log(`Resetting the password for ${owner.email}`);
    const first = await promptHidden('New password: ');
    const parsed = passwordSchema.safeParse(first);
    if (!parsed.success) {
      console.error(`Password rejected: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
      process.exitCode = 1;
      return;
    }
    const second = await promptHidden('Repeat new password: ');
    if (first !== second) {
      console.error('Passwords do not match. Nothing was changed.');
      process.exitCode = 1;
      return;
    }

    const passwordHash = await hashPassword(parsed.data);
    const revoked = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: owner.id },
        data: {
          passwordHash,
          passwordChangedAt: new Date(),
          failedLoginCount: 0,
          lockedUntil: null,
        },
      });
      const { count } = await tx.session.deleteMany({ where: { userId: owner.id } });
      await tx.auditLog.create({
        data: {
          userId: owner.id,
          action: AUDIT_ACTIONS.passwordReset,
          metadata: { sessionsSignedOut: count, via: 'cli' },
        },
      });
      return count;
    });

    console.log(`Password updated. ${revoked} session(s) signed out.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
