import { getTestDatabaseUrl, recreateDatabaseFromMigrations } from '../support/database.ts';

/** Recreates the integration database from the committed migrations before the suite runs. */
export default async function setup(): Promise<void> {
  await recreateDatabaseFromMigrations(getTestDatabaseUrl());
}
