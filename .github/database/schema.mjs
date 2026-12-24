import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  buildSchemaExport, classifyPlanHazards, hasBlockingDiagnostics, isDestructiveAction,
  planSchemaFiles, provisionCoLocatedShadow, segmentActions, supabaseProfile as profile,
} from '@supabase/pg-delta';
import pg from 'pg';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

// Read the actual Git blobs, including for the simulated merge on a PR.
function definitions(ref) {
  const paths = git('ls-tree', '-r', '-z', '--name-only', ref, '--', 'supabase/schemas/');
  return paths.split('\0').filter(Boolean).map(path => {
    assert(path.endsWith('.sql'), 'Expected SQL file: ' + path);
    return { name: path.slice('supabase/schemas/'.length), sql: git('show', ref + ':' + path) };
  });
}

function check(diagnostics) {
  if (hasBlockingDiagnostics(diagnostics, { strictCoverage: true })) {
    throw new Error(diagnostics.map(d => d.code + ' ' + d.message).join('\n'));
  }
}

// Portable DDL excludes instance-specific metadata and platform-owned objects.
export async function snapshot(db) {
  const { files, diagnostics } = await buildSchemaExport(db, { profile, scope: 'database' });
  check(diagnostics);
  return files.sort((a, b) => a.name < b.name ? -1 : 1);
}

async function compare(db, url, files) {
  const shadow = await provisionCoLocatedShadow(url);
  const scratch = new pg.Pool({ connectionString: shadow.url });
  try {
    const result = await planSchemaFiles(db, scratch, files, {
      profile, scope: 'database', renames: 'off', seedAssumedSchemas: true,
      strictDataStatements: true, strictFunctionBodies: true,
    });
    const { plan, loadDiagnostics, targetDiagnostics, driftDiagnostics } = result;
    check([...loadDiagnostics, ...targetDiagnostics, ...driftDiagnostics, ...(plan.diagnostics ?? [])]);
    assert.equal(result.skipped.length, 0, 'Unsupported statements in schema');
    const segments = segmentActions(plan.actions);
    assert(!segments.length || (segments.length === 1 && segments[0].transactional),
      'Split changes that need multiple transactions.');
    const statements = plan.actions.length ? [
      'SET LOCAL lock_timeout = 5000',
      'SET LOCAL statement_timeout = 60000',
      ...plan.preamble.map(({ name, value }) => 'SET LOCAL ' + name + ' = ' + value),
      ...plan.actions.map(action => action.sql),
    ] : [];
    const hazards = classifyPlanHazards(plan).kinds;
    if (plan.actions.some(isDestructiveAction)) hazards.unshift('destructive change');
    // pg-delta loads the declarations into this fresh database, including Auth dependencies.
    return { statements, hazards, freshHash: hash(await snapshot(scratch)) };
  } finally {
    await scratch.end();
    await shadow.cleanup();
  }
}

async function execute(db, statements) {
  if (!statements.length) return;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    for (const text of statements) await client.query({ text, queryMode: 'extended' });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function preview(url, base, desired) {
  const local = new URL(url);
  assert(local.hostname === '127.0.0.1' && !local.search, 'Preview requires a local database');
  assert(desired.length, 'Refusing an empty schema');
  const db = new pg.Pool({ connectionString: url });
  try {
    const baseline = base.length === 0;
    const initial = await compare(db, url, baseline ? desired : base);
    await execute(db, initial.statements);
    const before = hash(await snapshot(db));
    const { freshHash, ...change } = await compare(db, url, desired);
    if (baseline) assert(!change.statements.length, 'Baseline did not reproduce the schema');
    await execute(db, change.statements);
    const after = hash(await snapshot(db));
    if (change.statements.length) {
      assert.notEqual(before, after, 'Migration is invisible to the drift check');
      const retry = await compare(db, url, desired);
      assert(!retry.statements.length, 'Migration did not reach the declared schema');
    }
    // A reorder can produce no SQL yet change the next deployment's starting hash.
    assert.equal(after, freshHash,
      'Migration differs from a fresh build. Check column order and append new columns at the end.');
    return { baseline, base: hash(base), desired: hash(desired), before, after, ...change };
  } finally {
    await db.end();
  }
}

async function writePreview() {
  const change = await preview(process.env.TEST_DATABASE_URL, definitions(process.env.BEFORE), definitions('HEAD'));
  const sql = change.statements.length
    ? ['BEGIN', ...change.statements, 'COMMIT'].map(s => s.trimEnd().replace(/;?$/, ';')).join('\n')
    : '-- Verification only. No production SQL.';
  const dir = process.env.RUNNER_TEMP + '/preview';
  mkdirSync(dir);
  writeFileSync(dir + '/plan.json', JSON.stringify(change, null, 2));
  writeFileSync(dir + '/migration.sql', sql);
  const summary = text => appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
  summary(change.baseline ? '## Database baseline verification' : '## Database migration');
  if (change.hazards.length) summary('**Review required** — ' + change.hazards.join(', '));
  summary('\n' + (Buffer.byteLength(sql) > 750000 ? 'Review migration.sql in the artifact.'
    : sql.split('\n').map(line => '    ' + line).join('\n')));
}

export async function deploy(db, change) {
  assert(!change.baseline || !change.statements.length, 'Baseline must be read-only');
  const current = hash(await snapshot(db));
  if (current === change.after) return 'Already matches the declared schema. No SQL applied.';
  assert.equal(current, change.before, 'Production schema drift. No SQL was applied.');
  await execute(db, change.statements);
  assert.equal(hash(await snapshot(db)), change.after, 'SQL committed but verification failed.');
  return 'Verified production schema';
}

async function deployVerified() {
  let db;
  try {
    const url = new URL(process.env.SUPABASE_DB_URL);
    assert(['postgres:', 'postgresql:'].includes(url.protocol) && !url.search &&
      url.pathname === '/postgres' && (!url.port || url.port === '5432'), 'Invalid database URL');
    db = new pg.Pool({ connectionString: url.href, ssl: { rejectUnauthorized: true },
      connectionTimeoutMillis: 15000, max: 3 });
    const change = JSON.parse(readFileSync(process.env.RUNNER_TEMP + '/verified/plan.json', 'utf8'));
    console.log(await deploy(db, change));
  } catch (error) {
    // PostgreSQL errors can include row values. Keep them off public logs.
    const safe = ['Production schema drift. No SQL was applied.', 'SQL committed but verification failed.'];
    const message = safe.find(text => error.message.startsWith(text));
    console.error('::error::' + (message ?? 'Deployment failed. Verify live state and inspect private database logs.'));
    process.exitCode = 1;
  } finally {
    await db?.end();
  }
}

if (import.meta.main) {
  if (process.argv[2] === 'deploy') await deployVerified();
  else await writePreview();
}
