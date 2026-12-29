import { QueryFailedError } from 'typeorm';
import { isTemporaryDatabaseError } from './temporary-database-error';

const withCode = (code: string) => Object.assign(new Error('failed'), { code });
const query = (error: Error) => new QueryFailedError('SELECT 1', [], error);

describe('isTemporaryDatabaseError', () => {
  it.each([
    query(withCode('40P01')),
    query(withCode('40001')),
    query(withCode('57P01')),
    query(withCode('08006')),
    query(new Error('Connection terminated unexpectedly')),
    withCode('ECONNREFUSED'),
    new Error('timeout exceeded when trying to connect'),
  ])('recognizes %s', (error) => {
    expect(isTemporaryDatabaseError(error)).toBe(true);
  });

  it.each([
    query(withCode('23514')),
    query(withCode('23505')),
    query(withCode('42P01')),
    new Error('A wallet in the posting is missing'),
    'Connection terminated',
    undefined,
  ])('does not hide the defect behind %s', (error) => {
    expect(isTemporaryDatabaseError(error)).toBe(false);
  });
});
