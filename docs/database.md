# Supabase schema

## Capture the existing database

The baseline is a read-only export of application schema definitions. It excludes table contents and Supabase Auth provider settings. Existing records and the order schema stay unchanged.

1. Merge the export workflow into `main`. Restrict the GitHub environment `production-database` to `main` only.
2. Set two **environment secrets**. Use `SUPABASE_DB_URL` for the Supabase session pooler URI (postgres role, port 5432, database `postgres`, percent-encoded password, no query parameters). Use a random passphrase of at least 24 characters for `SCHEMA_EXPORT_PASSPHRASE`. The application's API keys cannot export a schema.
3. Run **Export database baseline** on `main`. Download the artifact within one day. Extract `baseline.7z` privately with the passphrase. Remove the passphrase secret after setup.
4. Inspect the SQL for sensitive literals in functions and comments before sharing it. This repository is public. Verify tables, views, triggers, grants, row policies and OAuth broker objects against the existing project. The Supabase profile filters platform-owned objects.
5. Place only the reviewed SQL under `supabase/schemas/`, preserving the exported subdirectories. Open a separate baseline PR. Never commit the archive, passwords or database records.
