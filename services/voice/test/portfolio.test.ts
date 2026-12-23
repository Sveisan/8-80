import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { portfolio, waitlist } from '../src/portfolio.ts';

test('portfolio keeps four private lists and ignores duplicates', async () => {
  assert.match(portfolio(), /href="\/me"/);
  const dir = mkdtempSync(join(tmpdir(), 'portfolio-'));
  try {
    const submit = (product: number, email = 'test@example.invalid') => waitlist({ product, email, lang: 'no' }, 'local', dir);
    for (let i = 0; i < 4; i++) assert.equal(await submit(i), 200);
    assert.equal(await submit(1, 'Test@example.invalid'), 200);
    assert.equal(await submit(4), 400);
    assert.equal(await submit(1, 'invalid'), 400);
    const db = new DatabaseSync(join(dir, 'waitlist.sqlite'), { readOnly: true });
    try { assert.equal(db.prepare('SELECT count(*) AS n FROM signups').get()?.['n'], 4); }
    finally { db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
