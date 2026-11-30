import { createClient, type User } from "@supabase/supabase-js";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Row = Record<string, unknown>;

const primaryKeys = {
  users: "user_id",
  budget: "categoryID",
  purchases: "purchaseID",
} as const;
type Table = keyof typeof primaryKeys;
type Data = Record<Table, Row[]>;

const directory = join(process.cwd(), ".local-data");
const filename = join(directory, "data.json");
const localOrigin = "http://local-data.invalid";
const guest: User = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: { name: "Guest" },
  created_at: "2020-01-01T00:00:00.000Z",
};

function readData(): Data {
  try {
    return JSON.parse(readFileSync(filename, "utf8")) as Data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;

    return {
      users: [
        { user_id: guest.id, name: "Guest", role: "teamAdministrator", picture: "", slack_userid: "" },
        { user_id: "00000000-0000-4000-8000-000000000002", name: "Sample Student", role: "student", picture: "", slack_userid: "" },
      ],
      budget: [
        { categoryID: "Season-General", categoryName: "General", categoryPhase: "Season", categoryBudget: 1000, categorySpent: 0, enabled: true },
      ],
      purchases: [],
    };
  }
}

function writeData(data: Data) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temporary = `${filename}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(temporary, filename);
}

function matchesFilter(column: string, expression: string): (row: Row) => boolean {
  if (expression.startsWith("eq.")) {
    const value = expression.slice(3);
    return (row) => row[column] != null && String(row[column]) === value;
  }
  if (expression.startsWith("in.(") && expression.endsWith(")")) {
    const values = expression.slice(4, -1).split(",").map((value) => value.replace(/^"|"$/g, ""));
    return (row) => row[column] != null && values.includes(String(row[column]));
  }
  throw new Error(`Unsupported local filter on ${column}`);
}

function localError(status: number, code: string, message: string) {
  return Response.json({ code, message, details: null, hint: null }, { status });
}

// Keep the app's Supabase query builders and run this subset of their REST
// requests directly against the local file. This transport never uses fetch.
const localFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const table = url.pathname.slice("/rest/v1/".length) as Table;
  if (url.origin !== localOrigin || url.pathname !== `/rest/v1/${table}` || !Object.hasOwn(primaryKeys, table)) {
    return localError(404, "LOCAL_ROUTE", "This operation is unavailable in local data mode");
  }

  const { method, headers } = request;
  const changes = method === "POST" || method === "PATCH" ? await request.json() as Row : {};
  const params = url.searchParams;
  const selection = params.get("select") ?? "*";
  const filters = [...params]
    .filter(([column]) => !["select", "order", "offset", "limit"].includes(column))
    .map(([column, expression]) => matchesFilter(column, expression));
  const matches = (row: Row) => filters.every((filter) => filter(row));

  // There are no awaits between reading and committing, so concurrent requests
  // in the dev server cannot overwrite each other's file updates.
  const data = readData();
  const key = primaryKeys[table];
  let affected = data[table].filter(matches);

  switch (method) {
    case "GET":
      break;
    case "POST": {
      if (table === "purchases") {
        let id = Number(changes.purchaseID);
        const existingIds = new Set(data.purchases.map((row) => row.purchaseID));
        while (existingIds.has(String(id))) id++;
        Object.assign(changes, { purchaseID: String(id), expidited: "NULL", "slack-thread-id": null });
      } else if (table === "budget") {
        changes.enabled ??= false;
      }
      affected = [changes];
      data[table].push(changes);
      break;
    }
    case "PATCH":
      if (table === "users" && "role" in changes && affected.some((row) => row.user_id === guest.id)) {
        return localError(403, "42501", "The local guest always has the Team Administrator role");
      }
      for (const row of affected) Object.assign(row, changes);
      break;
    case "DELETE":
      data[table] = data[table].filter((row) => !matches(row));
      break;
    default:
      return localError(405, "LOCAL_METHOD", "Unsupported local request method");
  }

  if (method !== "GET") {
    const ids = data[table].map((row) => row[key]);
    if (new Set(ids).size !== ids.length) {
      return localError(409, "23505", `Duplicate ${key}`);
    }
    writeData(data);
    if (!headers.get("prefer")?.includes("return=representation")) {
      return new Response(null, { status: 204 });
    }
  }

  const ordering = params.get("order");
  if (ordering) {
    const [column, direction] = ordering.split(".");
    const compare = new Intl.Collator("en", { numeric: true }).compare;
    affected.sort((a, b) => compare(String(a[column]), String(b[column])) * (direction === "desc" ? -1 : 1));
  }

  const offset = Number(params.get("offset") ?? 0);
  const limit = params.get("limit");
  const columns = selection.split(",").map((column) => column.replace(/^"|"$/g, ""));
  const rows = affected.slice(offset, limit === null ? undefined : offset + Number(limit)).map((row) =>
    selection === "*" ? row : Object.fromEntries(columns.map((column) => [column, row[column] ?? null]))
  );

  if (headers.get("accept")?.startsWith("application/vnd.pgrst.object+json")) {
    if (rows.length === 1) return Response.json(rows[0]);
    return localError(406, "PGRST116", "Expected exactly one row");
  }
  return Response.json(rows);
};

export function createLocalClient() {
  const client = createClient(localOrigin, "local-data", {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch: localFetch },
  });
  client.auth.getUser = async () => ({ data: { user: guest }, error: null });
  return client;
}
