// Run with bun test tests/order-edit.test.mjs
import { beforeEach, expect, mock, test } from "bun:test";
import * as slack from "../src/lib/slack";

const item = {
  id: "04ea6079-2457-4589-95c4-f4ad92645ac8",
  ItemName: "Cable", ItemCost: 10, ItemQuantity: 1, ItemLink: "",
};
const items = [{ ...item, ItemQuantity: 2 }];
let existing, saved, actor, stale;
const rpc = mock(async (name, args) => {
  expect(name).toBe("save_order");
  expect(args.p_id).toEqual(expect.any(String));
  if (args.p_revision !== null) {
    expect(args.p_id).toBe(existing.purchaseID);
    expect(args.p_revision).toBe(existing.revision);
  }
  saved = args.p_changes;
  return { data: stale ? null : { ...existing, ...saved, purchaseID: args.p_id }, error: null };
});

beforeEach(() => {
  existing = {
    purchaseID: "order", revision: "r1", createdAt: "2026-01-01T00:00:00Z",
    status: "needsAproval", cost: 10, requestor: "owner", items: [item],
    requestName: "Cables", vendor: "Shop", catagory: "Parts", expidited: "NULL",
    approvers: [
      { requiredRole: "studentLead", approver: "lead", approved: true },
      { requiredRole: "mentor", approver: "", approved: false },
    ],
  };
  saved = undefined;
  stale = false;
  actor = { id: "owner", role: "student" };
  rpc.mockClear();
});

mock.module("next/headers", () => ({ cookies: async () => ({}) }));
mock.module("next/server", () => ({ NextResponse: Response, after() {} }));
mock.module("@/lib/slack", () => ({
  ...slack, postSlackMessage: async () => null,
  updateSlackMessage: async () => {}, postSlackThreadReply: async () => {},
}));
mock.module("../utils/supabase/service", () => ({ createServiceClient: () => ({ rpc }) }));
mock.module("../utils/supabase/server", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: actor } }) },
    from(table) {
      const rows = { order_records: existing, users: actor, budget: { enabled: true } };
      return {
        select(fields) {
          if (table === "users" && fields === "uuid, name, pictureLink") {
            return { data: [{ uuid: actor.id, name: "Pat" }, { uuid: "lead", name: "Alex", pictureLink: "avatar" }] };
          }
          if (!fields && table === "order_records") return { data: [existing] };
          return this;
        },
        order() { return this; },
        range() {
          expect(table).toBe("order_records");
          return { data: [existing] };
        },
        eq(column, value) {
          if (table === "users") expect([column, value]).toEqual(["uuid", actor.id]);
          if (table === "order_records") expect([column, value]).toEqual(["purchaseID", existing.purchaseID]);
          return this;
        },
        maybeSingle() { return { data: rows[table] }; },
        single() { return this.maybeSingle(); },
        in(column, ids) {
          expect([table, column, ids]).toEqual(["order_records", "purchaseID", [existing.purchaseID]]);
          return { data: [existing] };
        },
      };
    },
  }),
}));

const { PATCH } = await import("../src/app/api/order/edit/route");
const { POST: create } = await import("../src/app/api/order/create/route");
const { POST: approve } = await import("../src/app/api/order/approve/route");
const { POST: withdraw } = await import("../src/app/api/order/withdraw/route");
const { POST: purchase } = await import("../src/app/api/order/bulkPurchase/route");
const { POST: setStatus } = await import("../src/app/api/order/setStatus/route");

function submit(handler, body) {
  return handler(new Request("http://localhost/api/order", {
    method: handler === PATCH ? "PATCH" : "POST",
    body: JSON.stringify(body),
  }));
}

function edit(status, changes) {
  existing.status = status;
  return submit(PATCH, { id: existing.purchaseID, ...changes });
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

test("notes survive older clients and note-only edits preserve approvals", async () => {
  existing.items = [{ ...item, comments: "Keep dry" }];
  for (const comments of [undefined, "Blue", ""]) {
    const response = await edit("approved", { items: [{ ...item, comments, ordered: true }] });
    expect(response.status).toBe(200);
    expect(saved.items).toEqual([{ ...item, comments: comments ?? "Keep dry" }]);
    expect(saved.approvers).toBeUndefined();
    expect(saved.status).toBeUndefined();
  }
});

test("invalid items, duplicate IDs and inconsistent standalone cost cannot be saved", async () => {
  for (const changes of [
    { items: [item, item] }, { items: [{ ...item, id: "invalid" }] },
    { items: [{ ...item, ItemQuantity: 0.5 }] }, { cost: 1 },
  ]) {
    expect((await edit("approved", changes)).status).toBe(400);
  }
  expect(rpc).not.toHaveBeenCalled();
});

for (const [cost, roles] of [[250, ["studentLead", "mentor"]], [250.01, ["studentLead", "mentorLead", "president"]]]) {
  test("creation derives approvals from the signed-in president and total of " + cost, async () => {
    actor.role = "president";
    const response = await submit(create, {
      title: "Test", vendor: "Shop", requestor: actor.id, category: "parts",
      items: [{ ...item, ItemCost: cost, comments: "Black", ordered: true }],
      status: "approved", cost: 1, approvers: [{ requiredRole: "mentor", approved: true }],
    });
    expect(response.status).toBe(200);
    expect(rpc.mock.calls[0][1].p_revision).toBeNull();
    expect(saved).toMatchObject({ status: "needsAproval", cost });
    expect(saved.items[0].id).not.toBe(item.id);
    expect(saved.items[0].comments).toBe("Black");
    expect(saved.items[0].ordered).toBeUndefined();
    expect(saved.approvers.map(a => a.requiredRole)).toEqual(roles);
    expect(saved.approvers.filter(a => a.approved)).toEqual([
      { requiredRole: cost > 250 ? "president" : "studentLead", approved: true, approver: actor.id },
    ]);
  });
}

const approval = { itemID: "order", approvalRole: "mentor" };
test("only an eligible approver can complete the outstanding approval", async () => {
  expect((await submit(approve, approval)).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
  actor = { id: "mentor-id", role: "mentor" };
  expect((await submit(approve, { ...approval, approver: "other" })).status).toBe(200);
  expect(saved.status).toBe("approved");
  expect(saved.approvers[1]).toEqual({ requiredRole: "mentor", approved: true, approver: actor.id });
});

test("only the original approver can withdraw and reopen an approved order", async () => {
  existing.status = "approved";
  existing.approvers[1] = { requiredRole: "mentor", approved: true, approver: "mentor-id" };
  expect((await submit(withdraw, approval)).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
  actor = { id: "mentor-id", role: "mentor" };
  expect((await submit(withdraw, approval)).status).toBe(200);
  expect(saved.status).toBe("needsAproval");
  expect(saved.approvers[0]).toEqual(existing.approvers[0]);
  expect(saved.approvers[1]).toEqual({ requiredRole: "mentor", approved: false, approver: "" });
});

test("concurrent changes return a conflict for edit, approval and status writes", async () => {
  actor.role = "mentor";
  stale = true;
  expect((await edit("needsAproval", { items })).status).toBe(409);
  expect((await submit(approve, approval)).status).toBe(409);
  expect((await submit(setStatus, { id: "order", status: "selfPurchased" })).status).toBe(409);
  expect(rpc).toHaveBeenCalledTimes(3);
  for (const [, args] of rpc.mock.calls) expect(args.p_revision).toBe(existing.revision);
});

test("bulk purchase requires the purchasing role, complete item set and valid fee", async () => {
  existing.status = "approved";
  const second = { ...item, id: crypto.randomUUID(), ItemQuantity: 2 };
  existing.items = [item, second];
  const ids = [second.id, item.id];
  const buy = (orderedItemIds, feeShare = 1.25) => submit(purchase, {
    orders: [{ id: "order", orderedItemIds, feeShare, orderNumber: "ABC" }],
  });
  actor.role = "president";
  expect((await buy(ids)).status).toBe(403);
  actor.role = "programDirector";
  for (const selection of [[item.id], [item.id, item.id], [item.id, crypto.randomUUID()]]) {
    expect((await buy(selection)).status).toBe(400);
  }
  expect((await buy(ids, -1)).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  expect((await buy(ids)).status).toBe(200);
  expect(saved).toEqual({ status: "purchased", cost: 31.25, vendorOrderNumber: "ABC" });
  actor.role = "teamAdministrator";
  stale = true;
  expect((await buy(ids)).status).toBe(409);
});

test("orders expose the original response fields with dates, profile pictures and notes", async () => {
  existing.items = [{ ...item, comments: "Blue" }];
  const { GET } = await import("../src/app/api/order/getOrders/route");
  const { parsed } = await (await GET()).json();
  expect(parsed[0]).toMatchObject({
    id: "order", requestor: "Pat", requestedDate: "2026-01-01T00:00:00.000Z",
    catagory: "Parts", expidited: "NULL", items: existing.items,
  });
  expect(parsed[0].approvers[0]).toMatchObject({ approverName: "Alex", approverPicture: "avatar" });
  expect(parsed[0].approvers[1].approved).toBe(false);
  expect(parsed[0].revision).toBeUndefined();
});

test("CSV includes item quantities, prices, order cost and the existing status label", async () => {
  const { GET } = await import("../src/app/api/order/export/route");
  expect(await (await GET()).text()).toContain("order,Cables,Parts,needsAproval,Cable x1 ($10.00 ea),Shop,10.00");
});

test("expedite attribution survives an edit that resets normal approvals", async () => {
  existing.expidited = "requested";
  expect((await edit("needsAproval", { expidited: "approved" })).status).toBe(403);
  actor = { id: "director", role: "programDirector" };
  expect((await edit("needsAproval", { expidited: "approved" })).status).toBe(200);
  const decision = { requiredRole: "programDirector", approved: true, approver: actor.id };
  expect(saved.approvers.at(-1)).toEqual(decision);
  Object.assign(existing, saved);
  actor = { id: "owner", role: "student" };
  expect((await edit("approved", { items })).status).toBe(200);
  expect(saved.approvers.map(a => a.approved)).toEqual([false, false, true]);
  expect(saved.approvers.at(-1)).toEqual(decision);
});
