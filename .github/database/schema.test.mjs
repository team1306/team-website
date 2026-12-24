import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { provisionCoLocatedShadow } from '@supabase/pg-delta';
import pg from 'pg';
import { deploy, preview, snapshot } from './schema.mjs';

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
  assert.match(await deploy(db, baseline), /Already matches/);
  await assert.rejects(deploy(db, { ...baseline, statements: [add] }), /read-only/);
  await db.query(add);
  await assert.rejects(deploy(db, baseline), /drift/);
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

test('generated SQL preserves existing rows, blocks drift and is safe to retry', async t => {
  const { db } = await database(t);
  await db.query(create);
  await db.query('INSERT INTO public.orders VALUES (1, 42)');
  const change = await preview((await database(t)).url, schema(create), schema(create + add));
  assert.equal(change.baseline, false);
  assert.notEqual(change.before, change.after);
  assert.match(change.statements.join('\n'), /ADD COLUMN/i);

  await db.query('CREATE TABLE public.unreviewed (id integer)');
  const drift = await snapshot(db);
  await assert.rejects(deploy(db, change), /drift/);
  assert.deepEqual(await snapshot(db), drift);
  await db.query('DROP TABLE public.unreviewed');

  assert.match(await deploy(db, change), /Verified/);
  assert.match(await deploy(db, change), /Already matches/);
  assert.deepEqual((await db.query('SELECT * FROM public.orders')).rows,
    [{ id: 1, cost: 42, approved: false }]);
});

test('a failing statement rolls back earlier changes in the same deployment', async t => {
  const { db } = await database(t);
  await db.query(create);
  const before = await snapshot(db);
  const change = await preview((await database(t)).url, schema(create), schema(create + add));
  change.statements.push('SELECT 1 / 0');
  await assert.rejects(deploy(db, change), { code: '22012' });
  assert.deepEqual(await snapshot(db), before);
});

test('a captured grant and row policy allow only approved orders to be read', async t => {
  const { db: dev } = await database(t);
  const { db } = await database(t);
  await dev.query(create + add);
  await db.query(create + add);
  await db.query('INSERT INTO public.orders VALUES (1, 42, false), (2, 32, true)');
  await dev.query(`
    ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON public.orders TO authenticated;
    CREATE POLICY approved_orders ON public.orders FOR SELECT TO authenticated USING (approved);
  `);
  const change = await preview((await database(t)).url, await snapshot(db), await snapshot(dev));
  await deploy(db, change);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE authenticated');
    assert.deepEqual((await client.query('SELECT id FROM public.orders')).rows, [{ id: 2 }]);
    await assert.rejects(client.query('DELETE FROM public.orders'), { code: '42501' });
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});

test('the deployment gate requires matching SQL and metadata from a successful merged PR', t => {
  const root = mkdtempSync(join(tmpdir(), 'db-review-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, 'preview');
  mkdirSync(path);
  writeFileSync(join(path, 'plan.json'), '{"before":"first","after":"second"}');
  writeFileSync(join(path, 'migration.sql'), 'ALTER TABLE example ADD cost numeric;');
  execFileSync('zip', ['-q', '../artifact.zip', 'plan.json', 'migration.sql'], { cwd: path });
  // Match GitHub CLI responses without contacting GitHub or using credentials.
  writeFileSync(join(root, 'gh'), `#!/usr/bin/env bash
set -eu
case "$2" in
  repos/team/project/commits/merged/pulls)
    echo '[{"number":5,"merged_at":"today","merge_commit_sha":"merged","base":{"ref":"main"},"head":{"sha":"proposed"}}]' ;;
  repos/team/project/actions/workflows/database.yml/runs*head_sha=proposed*)
    echo '{"workflow_runs":[{"id":18,"head_sha":"proposed","pull_requests":'"$LINKS"',"conclusion":"'"$RESULT"'"}]}' ;;
  repos/team/project/actions/runs/18/artifacts)
    echo '{"artifacts":[{"name":"preview-5-proposed","id":19,"expired":'"$EXPIRED"'}]}' ;;
  repos/team/project/actions/artifacts/19/zip)
    cat "$RUNNER_TEMP/artifact.zip" ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
  function verify(overrides = {}) {
    return spawnSync('bash', ['.github/database/verify-review.sh'], {
      encoding: 'utf8',
      env: { PATH: root + ':' + process.env.PATH, GITHUB_REPOSITORY: 'team/project',
        GITHUB_SHA: 'merged', RUNNER_TEMP: root, GITHUB_STEP_SUMMARY: join(root, 'summary'),
        RESULT: 'success', LINKS: '[]', EXPIRED: 'false', ...overrides },
    });
  }
  const valid = verify();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(verify({ LINKS: '[{"number":5}]' }).status, 0);
  assert.notEqual(verify({ LINKS: '[{"number":7}]' }).status, 0);
  assert.notEqual(verify({ RESULT: 'failure' }).status, 0);
  assert.notEqual(verify({ EXPIRED: 'true' }).status, 0);
  assert.notEqual(verify({ GITHUB_SHA: 'direct' }).status, 0);
  writeFileSync(join(path, 'migration.sql'), 'SELECT 1;');
  assert.notEqual(verify().status, 0);
});
