# Supabase schema

## Capture the existing database

The baseline is a read-only export of application schema definitions. It excludes table contents and Supabase Auth provider settings. Existing records and the order schema stay unchanged.

1. Merge the export workflow into `main`. Restrict the GitHub environment `production-database` to `main` only.
2. Set two **environment secrets**. Use `SUPABASE_DB_URL` for the Supabase session pooler URI (postgres role, port 5432, database `postgres`, percent-encoded password, no query parameters). Use a random passphrase of at least 24 characters for `SCHEMA_EXPORT_PASSPHRASE`. The application's API keys cannot export a schema.
3. Run **Export database baseline** on `main`. Download the artifact within one day. Extract `baseline.7z` privately with the passphrase. Remove the passphrase secret after setup.
4. Inspect the SQL for sensitive literals in functions and comments before sharing it. This repository is public. Verify tables, views, triggers, grants, row policies and OAuth broker objects against the existing project. The Supabase profile filters platform-owned objects.
5. Place only the reviewed SQL under `supabase/schemas/`, preserving the exported subdirectories. Open a separate baseline PR. Never commit the archive, passwords or database records.

## Review a schema change

Edit the desired table, function or policy definition in place under `supabase/schemas/`. Keep only SQL definitions there. Commit no generated migrations, data or secrets. Development deployments stay manual.

**Append new columns after the existing columns and preserve their order.** PostgreSQL adds columns at the end. The preview compares the migrated schema with a fresh build, even when a reorder generates no SQL. This keeps the next deployment’s starting schema consistent with production.

Require **Database schema review** in the main branch ruleset. The check uses a disposable Supabase instance (PostgreSQL 17) and the pinned pg-delta engine to reconstruct the base, apply the proposed changes and verify the result. The first import should show **Database baseline verification** with no SQL to deploy.

Inspect the job summary and the complete `migration.sql` artifact before approving. A rename can appear as a drop and an addition. Split destructive transformations into separate reviewed steps that preserve existing data. Tests on empty tables cannot prove new constraints will accept live rows.

## Production deployment

Keep code owner approval, stale review dismissal and an up-to-date branch requirement on `main`. After merge, Actions regenerates the change and matches both SQL and metadata against the successful PR artifact. The production job uses only the regenerated copy. Check the `production-database` deployment history for the result. Artifacts expire after 30 days.

- **First import** only verifies that the live schema matches Git. Never reset production to fix a mismatch.
- **Missing or stale review** stops deployment. Refresh the PR preview before merging. After a blocked merge, reconcile Git with the deployed schema through review before resubmitting.
- **Unexpected schema differences** stop deployment before writes. Compare a private export with the last successful version. Do not bypass this check.
- **SQL errors** roll back the transaction. Check live state before retrying, especially after a lost connection. Verification after commit cannot roll changes back. Pause releases, inspect private database logs and recover missing data from a verified backup if needed.

Wait for verification before merging the next schema change. Coordinate application deployment separately.
