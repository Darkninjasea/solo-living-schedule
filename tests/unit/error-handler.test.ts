import { describe, expect, it } from 'vitest';
import { Prisma } from '../../server/src/lib/prisma.ts';
import { toAppError } from '../../server/src/middleware/error-handler.ts';

const known = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('x', { code, clientVersion: 'test' });

describe('server error mapping', () => {
  it('turns database errors into clear answers without internals', () => {
    expect(toAppError(known('P2002'))).toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(toAppError(known('P2025'))).toMatchObject({ status: 404 });
    expect(toAppError(known('P2003'))).toMatchObject({ status: 409 });
    expect(toAppError(known('P2034'))).toMatchObject({
      status: 503,
      headers: { 'Retry-After': '1' },
    });
    // Anything else stays a generic 500 (the handler logs it and says nothing more).
    expect(toAppError(new Error('boom'))).toBeNull();
    expect(toAppError(known('P1000'))).toBeNull();
  });
  it('answers malformed bodies with 400 and 413', () => {
    expect(toAppError({ type: 'entity.parse.failed' })).toMatchObject({ status: 400 });
    expect(toAppError({ type: 'entity.too.large' })).toMatchObject({ status: 413 });
  });
});
