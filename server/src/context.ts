import type { AppConfig } from './config/env.ts';
import type { Logger } from './lib/logger.ts';
import type { PrismaClient } from './lib/prisma.ts';

/** Dependencies shared by every service. Passed explicitly so tests can build isolated apps. */
export interface AppContext {
  config: AppConfig;
  prisma: PrismaClient;
  logger: Logger;
}
