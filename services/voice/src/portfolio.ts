import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { repoRoot } from './config.ts';

let home: string | undefined;
export const portfolio = () => home ??= readFileSync(resolve(repoRoot, 'brand/assets/index.html'), 'utf8');
const hits = new Map<string, number>();
let reset = 0;
let total = 0;

export async function waitlist(data: unknown, client: string, dir = resolve(repoRoot, 'runs/portfolio')): Promise<number> {
  if (Date.now() >= reset) { hits.clear(); total = 0; reset = Date.now() + 60000; }
  const n = (hits.get(client) ?? 0) + 1;
  if (++total > 100 || n > 10) return 429;
  hits.set(client, n);
  const { email, product, lang } = data as Record<string, unknown>;
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@,;<>]{1,64}@[^\s@,;<>]+\.[^\s@,;<>.]{2,}$/.test(email)
    || typeof product !== 'number' || ![0, 1, 2, 3].includes(product) || (lang !== 'en' && lang !== 'no')) return 400;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(resolve(dir, 'waitlist.sqlite'));
    try {
      db.exec('CREATE TABLE IF NOT EXISTS signups(product INTEGER, email TEXT COLLATE NOCASE, lang TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(product,email))');
      db.prepare('INSERT OR IGNORE INTO signups(product,email,lang) VALUES(?,?,?)').run(product, email, lang);
    } finally { db.close(); }
    return 200;
  } catch { return 503; }
}
