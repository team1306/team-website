import assert from 'node:assert/strict';
import test from 'node:test';
import { provisionCoLocatedShadow } from '@supabase/pg-delta';
import pg from 'pg';
import { preview, snapshot } from './schema.mjs';

async function database(t) {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert(url.hostname === '127.0.0.1' && !url.search);
  const scratch = await provisionCoLocatedShadow(url.href);
  const db = new pg.Pool({ connectionString: scratch.url });
  t.after(async () => {
    await db.end();
    await scratch.cleanup();
  });
  return { db, url: scratch.url };
}

const schema = sql => [{ name: 'orders.sql', sql }];
const create = 'CREATE TABLE public.orders (id integer PRIMARY KEY, cost integer NOT NULL);';
const add = 'ALTER TABLE public.orders ADD COLUMN approved boolean NOT NULL DEFAULT false;';

test('a first capture reproduces the existing definitions without rows or production SQL', async t => {
  const { db } = await database(t);
  await db.query(create);
  const files = await snapshot(db);
  await db.query('INSERT INTO public.orders VALUES (1, 42)');
  assert.deepEqual(await snapshot(db), files);
  const baseline = await preview((await database(t)).url, [], files);
  assert.equal(baseline.baseline, true);
  assert.deepEqual(baseline.statements, []);
  assert.equal(baseline.before, baseline.after);
});

test('preview rejects an empty schema and data in declarative files', async t => {
  const { url } = await database(t);
  await assert.rejects(preview(url, schema(create), []), /empty schema/);
  await assert.rejects(preview(url, [], schema(create + 'INSERT INTO public.orders VALUES (1, 42);')),
    /data statement|rows found/i);
});

test('preview rejects an addition in the middle of the column list', async t => {
  const middle = schema('CREATE TABLE public.orders (id integer PRIMARY KEY, note text, cost integer NOT NULL);');
  await assert.rejects(preview((await database(t)).url, schema(create), middle), /column order/i);
});

test('preview rejects reordering columns even when no SQL is generated', async t => {
  const reordered = schema('CREATE TABLE public.orders (cost integer NOT NULL, id integer PRIMARY KEY);');
  await assert.rejects(preview((await database(t)).url, schema(create), reordered), /column order/i);
});

test('appending a column produces the starting schema for the next migration', async t => {
  const appended = schema('CREATE TABLE public.orders (id integer PRIMARY KEY, cost integer NOT NULL, note text);');
  const first = await preview((await database(t)).url, schema(create), appended);
  const next = [...appended, { name: 'vendors.sql', sql: 'CREATE TABLE public.vendors (id integer);' }];
  const second = await preview((await database(t)).url, appended, next);
  assert.equal(first.after, second.before);
});

test('independent previews agree and flag the removal of a column', async t => {
  const base = schema(create + add);
  const desired = schema(create);
  const first = await preview((await database(t)).url, base, desired);
  const second = await preview((await database(t)).url, base, desired);
  assert.deepEqual(first, second);
  assert.match(first.statements.join('\n'), /DROP COLUMN/i);
  assert(first.hazards.includes('destructive change'));
});
