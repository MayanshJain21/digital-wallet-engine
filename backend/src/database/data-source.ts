import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadEnvironment } from '../config/load-environment';
import { buildDatabaseOptions } from './database.options';

/** Used only by the TypeORM command line. */
export default new DataSource(buildDatabaseOptions(loadEnvironment()));
