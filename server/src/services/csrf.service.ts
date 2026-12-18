import { generateToken, hmacSha256Hex, safeEqual } from '../utils/crypto.ts';

const ANONYMOUS_BINDING = 'anonymous';

/**
 * Signed double-submit CSRF tokens (OWASP).
 *
 * token = <random>.<HMAC(secret, binding + "!" + random)>
 *
 * The binding is the SHA-256 of the current session token (or "anonymous"), so a token
 * minted for one session is useless in any other. The server also requires the token in
 * both a SameSite=Strict cookie and the X-CSRF-Token header.
 */
export class CsrfService {
  constructor(private readonly secret: string) {}

  issue(sessionTokenHash: string | null): string {
    const random = generateToken(24);
    return `${random}.${this.sign(random, sessionTokenHash)}`;
  }

  verify(token: string | undefined | null, sessionTokenHash: string | null): boolean {
    if (!token || token.length > 256) return false;
    const separator = token.indexOf('.');
    if (separator <= 0) return false;
    const random = token.slice(0, separator);
    const signature = token.slice(separator + 1);
    return safeEqual(signature, this.sign(random, sessionTokenHash));
  }

  private sign(random: string, sessionTokenHash: string | null): string {
    return hmacSha256Hex(this.secret, `${sessionTokenHash ?? ANONYMOUS_BINDING}!${random}`);
  }
}
