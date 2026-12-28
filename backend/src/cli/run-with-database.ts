import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadEnvironment } from '../config/load-environment';
import { buildDatabaseOptions } from '../database/database.options';

/** Runs a command-line task, prints the message it returns and closes the connection. */
export async function runWithDatabase(
  task: (dataSource: DataSource) => Promise<string>,
): Promise<void> {
  try {
    const dataSource = new DataSource(buildDatabaseOptions(loadEnvironment()));
    await dataSource.initialize();
    try {
      console.log(await task(dataSource));
    } finally {
      await dataSource.destroy();
    }
  } catch (error) {
    // The message only: a full database error would print the bound values.
    console.error(error instanceof Error ? error.message : 'Unknown error');
    process.exitCode = 1;
  }
}
