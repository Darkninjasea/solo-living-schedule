import { argon2id, hash, needsRehash, verify } from 'argon2';

/**
 * Argon2id parameters (RFC 9106 / OWASP): 64 MiB memory, 3 iterations, 1 lane.
 * Changing these is safe — existing hashes are verified with their embedded parameters
 * and transparently upgraded on the next successful sign-in.
 */
export const ARGON2_OPTIONS = {
  type: argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
} as const;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    // Malformed hash: treat as a failed verification rather than a server error.
    return false;
  }
}

export function passwordNeedsRehash(passwordHash: string): boolean {
  try {
    return needsRehash(passwordHash, ARGON2_OPTIONS);
  } catch {
    return true;
  }
}

let dummyHashPromise: Promise<string> | undefined;

/**
 * Verifies against a throwaway hash so that sign-in attempts for unknown emails take
 * about as long as attempts for the real owner (prevents account discovery by timing).
 */
export async function burnPasswordVerification(password: string): Promise<void> {
  dummyHashPromise ??= hashPassword('dummy-password-for-timing-equalisation');
  await verifyPassword(await dummyHashPromise, password);
}
