import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const rawUrl = process.env.DATABASE_URL || '';
// Normalize SQLAlchemy postgresql+psycopg:// prefix and strip sslmode so pg uses our ssl config
const pgUrl = rawUrl
  .replace(/^postgresql\+psycopg:\/\//, 'postgresql://')
  .replace(/[?&]sslmode=[^&]+/, '');

export const pool = pgUrl
  ? new pg.Pool({
      connectionString: pgUrl,
      ssl: pgUrl.includes('localhost') || pgUrl.includes('127.0.0.1') ? false : { rejectUnauthorized: false },
    })
  : null;

export async function query(text, params = []) {
  if (!pool) throw new Error('DATABASE_URL is not configured');
  return pool.query(text, params);
}
