import { neon } from '@neondatabase/serverless';

export function connectDatabase() {
  const url = process.env.DATABASE_URL?.trim();
  return url ? neon(url) : null;
}
