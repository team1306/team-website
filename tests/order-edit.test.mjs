// Run with bun test tests/order-edit.test.mjs
import { expect, mock, test } from "bun:test";

let existing;
let saved;
const purchases = {
  select() { return this; },
  eq() { return this; },
  maybeSingle() { return { data: saved ?? existing }; },
  update(values) { saved = values; return this; },
};

mock.module("next/headers", () => ({ cookies: async () => ({}) }));
let afterTask;
mock.module("next/server", () => ({ NextResponse: Response, after(task) { afterTask = task; } }));
mock.module("../utils/supabase/server", () => ({
  createClient: () => ({ from: () => purchases }),
}));
mock.module("@/lib/orderActor", () => ({
  getOrderActor: async () => ({ id: "owner", role: "student" }),
}));
mock.module("@/lib/budget", () => ({ recalculateCategorySpent: async () => null }));

const { PATCH } = await import("../src/app/api/order/edit/route");
const item = { id: "1", ItemName: "Cable", ItemCost: 10, ItemQuantity: 1, ItemLink: "" };
const items = [{ ...item, ItemQuantity: 2 }];

async function edit(status, changes) {
  existing = { status, cost: 10, requestor: "owner", items: [item] };
  saved = undefined;
  return PATCH(new Request("http://localhost/api/order/edit", {
    method: "PATCH",
    body: JSON.stringify({ id: "order", ...changes }),
  }));
}

for (const status of ["rejected", "onHold", "purchased", "selfPurchased", "recived"]) {
  test(status + " orders reject item and cost edits without writing", async () => {
    for (const changes of [{ items }, { cost: 20 }, { cost: 10, clearApprovers: true }]) {
      expect((await edit(status, changes)).status).toBe(409);
      expect(saved).toBeUndefined();
    }
  });
}

for (const status of ["needsAproval", "approved"]) {
  test(status + " orders reset approvals after item changes", async () => {
    expect((await edit(status, { items })).status).toBe(200);
    expect(saved).toMatchObject({ status: "needsAproval", cost: 20 });
    expect(saved.approvers.map(a => a.approved)).toEqual([false, false]);
  });
}

test("editing an approved order to exactly $250 keeps the lower approval tier", async () => {
  const items = [
    { ...item, ItemCost: 32.13, ItemQuantity: 3 },
    { ...item, id: "2", ItemCost: 153.61 },
  ];
  expect((await edit("approved", { items })).status).toBe(200);
  expect(saved.status).toBe("needsAproval");
  expect(saved.approvers.map(a => a.requiredRole)).toEqual(["studentLead", "mentor"]);
});

test("an edit cannot silently override a hold", async () => {
  expect((await edit("needsAproval", { status: "onHold", items })).status).toBe(400);
  expect(saved).toBeUndefined();
});

test("explicit resume and receipt actions still work", async () => {
  for (const [from, status] of [["onHold", "needsAproval"], ["purchased", "recived"]]) {
    expect((await edit(from, { status, reason: "Confirmed" })).status).toBe(200);
    expect(saved).toEqual({ status, reason: "Confirmed" });
  }
});

test("consecutive edits each save, reset approvals, and notify Slack", async () => {
  const realFetch = globalThis.fetch;
  const { SLACK_BOT_TOKEN, SLACK_CHANNEL_ID } = process.env;
  const messages = [];
  process.env.SLACK_BOT_TOKEN = "test-token";
  process.env.SLACK_CHANNEL_ID = "test-channel";
  globalThis.fetch = async (url, init) => {
    messages.push({ url: String(url), ...JSON.parse(init.body) });
    return Response.json({ ok: true });
  };

  try {
    existing = { status: "approved", cost: 10, requestor: "owner", items: [item], "slack-thread-id": "1.0" };

    for (const [changes, line] of [
      [{ ItemQuantity: 2 }, "qty 1 → 2"],
      [{ ItemQuantity: 3 }, "qty 2 → 3"],
      [{ comments: "Use the long one" }, "note updated"],
    ]) {
      saved = undefined;
      messages.length = 0;
      const response = await PATCH(new Request("http://localhost/api/order/edit", {
        method: "PATCH",
        body: JSON.stringify({ id: "1", items: [{ ...existing.items[0], ...changes }] }),
      }));

      expect(response.status).toBe(200);
      expect(saved.items[0]).toMatchObject(changes);
      await afterTask();
      expect(messages.some((m) => m.url.endsWith("chat.postMessage") && m.text.includes(line))).toBe(true);
      expect(messages.some((m) => m.url.endsWith("chat.update"))).toBe(true);

      // The next edit starts from what this one stored.
      existing = { ...existing, ...saved };
      saved = undefined;
    }

    expect(existing).toMatchObject({ status: "needsAproval", cost: 30 });
  } finally {
    globalThis.fetch = realFetch;
    for (const [key, value] of Object.entries({ SLACK_BOT_TOKEN, SLACK_CHANNEL_ID })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
