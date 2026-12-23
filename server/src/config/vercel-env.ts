/**
 * Settings for the Vercel edition. The TiDB Cloud integration may provide the database as
 * separate TIDB_* values, or as a Prisma-style URL; both become this app's DATABASE_URL.
 */
export function vercelEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {
    ...env,
    NODE_ENV: 'production',
    // Vercel serves HTTPS and sets X-Forwarded-For itself.
    COOKIE_SECURE: 'true',
    TRUST_PROXY: '1',
    // Vercel's CDN serves the web app.
    SERVE_WEB_DIST: 'false',
    REGISTRATION: env.REGISTRATION || 'invite-only',
    // Functions have no lasting disk, so automatic backup files can't be kept.
    BACKUP_KEY: '',
  };
  const databaseUrl = vercelDatabaseUrl(env);
  if (databaseUrl) out.DATABASE_URL = databaseUrl;
  // Email through a Gmail account: its address and an app password (never the normal password).
  const gmail = env.GMAIL_USER?.trim();
  const appPassword = env.GMAIL_APP_PASSWORD?.replace(/\s+/g, '');
  if (!env.SMTP_URL && gmail && appPassword) {
    out.SMTP_URL = `smtps://${encodeURIComponent(gmail)}:${encodeURIComponent(appPassword)}@smtp.gmail.com:465`;
    out.MAIL_FROM = `SOLO LIVING SCHEDULE <${gmail}>`;
  }
  if (!env.APP_URL && env.VERCEL_PROJECT_PRODUCTION_URL) {
    out.APP_URL = `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return out;
}

const LOOPBACK = new Set(['localhost', '127.0.0.1']);

export function vercelDatabaseUrl(env: NodeJS.ProcessEnv): string | undefined {
  let url: URL;
  if (env.DATABASE_URL?.trim()) {
    url = new URL(env.DATABASE_URL.trim());
  } else if (env.TIDB_HOST && env.TIDB_USER && env.TIDB_PASSWORD) {
    url = new URL('mysql://localhost');
    url.hostname = env.TIDB_HOST;
    url.port = env.TIDB_PORT || '4000';
    url.username = encodeURIComponent(env.TIDB_USER);
    url.password = encodeURIComponent(env.TIDB_PASSWORD);
    url.pathname = `/${env.TIDB_DATABASE || 'test'}`;
  } else {
    return undefined;
  }
  if (url.pathname === '' || url.pathname === '/') url.pathname = '/test';
  // A database across the internet is always reached over TLS.
  if (!LOOPBACK.has(url.hostname)) url.searchParams.set('ssl', 'true');
  // Each function instance keeps its own small pool.
  if (!url.searchParams.has('connection_limit')) url.searchParams.set('connection_limit', '5');
  return url.toString();
}
