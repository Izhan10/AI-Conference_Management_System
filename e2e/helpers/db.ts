import path from 'node:path';
import { createRequire } from 'node:module';
import { SERVER_DIR, assertTestDbIsSeparate, testDatabaseUrl } from './env';

const require = createRequire(path.join(SERVER_DIR, 'package.json'));
const { Client } = require('pg') as {
  Client: new (config: { connectionString: string; connectionTimeoutMillis?: number }) => {
    connect(): Promise<void>;
    query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>;
    end(): Promise<void>;
  };
};

/** Runs queries ONLY against the separate TEST database. */
export const withDb = async <T>(
  fn: (client: { query(sql: string, params?: unknown[]): Promise<{ rows: any[] }> }) => Promise<T>
): Promise<T> => {
  assertTestDbIsSeparate();
  const client = new Client({
    connectionString: testDatabaseUrl(),
    connectionTimeoutMillis: 30000,
  });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
};

export const query = async (sql: string, params: unknown[] = []): Promise<any[]> =>
  withDb(async (client) => (await client.query(sql, params)).rows);

export const queryOne = async (sql: string, params: unknown[] = []): Promise<any> => {
  const rows = await query(sql, params);
  return rows[0] ?? null;
};
