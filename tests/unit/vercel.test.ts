import { describe, expect, it } from 'vitest';
import { vercelDatabaseUrl, vercelEnv } from '../../server/src/config/vercel-env.ts';
import { splitStatements } from '../../server/src/scripts/migrate-vercel.ts';

describe('Vercel settings', () => {
  it('builds the database address from TiDB values, always over TLS', () => {
    const url = new URL(
      vercelDatabaseUrl({
        TIDB_HOST: 'db.example.com',
        TIDB_USER: 'a.root',
        TIDB_PASSWORD: 'p@/s',
      })!,
    );
    expect(url.host).toBe('db.example.com:4000');
    expect(decodeURIComponent(url.password)).toBe('p@/s');
    expect(url.pathname).toBe('/test');
    expect(url.searchParams.get('ssl')).toBe('true');
  });
  it('adds TLS to a Prisma-style address and reports a missing database', () => {
    expect(vercelDatabaseUrl({ DATABASE_URL: 'mysql://u:p@h:4000/d?sslaccept=strict' })).toContain(
      'ssl=true',
    );
    expect(vercelDatabaseUrl({})).toBeUndefined();
  });
  it('keeps secure cookies and closed sign-up', () => {
    expect(vercelEnv({ COOKIE_SECURE: 'false' })).toMatchObject({
      COOKIE_SECURE: 'true',
      REGISTRATION: 'invite-only',
    });
  });
  it('sends email through Gmail once both values are set', () => {
    expect(vercelEnv({ GMAIL_USER: 'me@gmail.com' }).SMTP_URL).toBeUndefined();
    expect(
      vercelEnv({ GMAIL_USER: 'me@gmail.com', GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop' }),
    ).toMatchObject({
      SMTP_URL: 'smtps://me%40gmail.com:abcdefghijklmnop@smtp.gmail.com:465',
      MAIL_FROM: 'SOLO LIVING SCHEDULE <me@gmail.com>',
    });
  });
  it('splits migrations into statements', () => {
    expect(splitStatements('-- note;\nCREATE TABLE a (\n x INT\n);\n\nSET b = 1;')).toEqual([
      'CREATE TABLE a (\n x INT\n)',
      'SET b = 1',
    ]);
  });
});
