import { parseOrderItems, saveOrder, type OrderItem, type OrderRecord } from "@/lib/orderStore";
import { getOrderActor } from "@/lib/orderActor";
import { after, NextRequest, NextResponse } from "next/server";
import { createClient } from "../../../../../utils/supabase/server";
import { cookies } from 'next/headers'
import { currency, escapeSlack, getCost, buildSlackBlocks, updateSlackMessage, postSlackThreadReply } from "@/lib/slack";
import { purchaserSlackID } from "@/lib/constants";
import { canEditOrderDetails, canEditStatus, isOrderAdmin, generateApprovers, isPurchasedOrder } from "@/lib/orderPolicy";

export interface OrderData {
  id: string;
  title?: string;
  cost?: number;
  requestor?: string;
  category?: string;
  status?: string;
  items?: OrderItem[];
  vendor?: string;
  reason?: string;
  clearApprovers?: boolean;
  expidited?: string;
}

function diffItems(oldItems: OrderItem[], newItems: OrderItem[]): string[] {
  const oldMap = new Map(oldItems.map((item) => [item.id, item]));
  const newMap = new Map(newItems.map((item) => [item.id, item]));
  const lines: string[] = [];

  for (const item of newItems) {
    const old = oldMap.get(item.id);
    const name = escapeSlack(item.ItemName);

    if (!old) {
      lines.push(`Added ${name} (qty ${item.ItemQuantity}, ${currency.format(item.ItemCost)})`);
      continue;
    }

    const changes: string[] = [];
    if (old.ItemName !== item.ItemName) {
      changes.push(`name "${escapeSlack(old.ItemName)}" → "${name}"`);
    }
    if (old.ItemQuantity !== item.ItemQuantity) {
      changes.push(`qty ${old.ItemQuantity} → ${item.ItemQuantity}`);
    }
    if (old.ItemCost !== item.ItemCost) {
      changes.push(`cost ${currency.format(old.ItemCost)} → ${currency.format(item.ItemCost)}`);
    }
    if (old.ItemLink !== item.ItemLink) {
      changes.push(`link updated`);
    }

    if (changes.length > 0) {
      lines.push(`Edited ${name}: ${changes.join(", ")}`);
    }
  }

  for (const item of oldItems) {
    if (!newMap.has(item.id)) {
      lines.push(`Removed ${escapeSlack(item.ItemName)}`);
    }
  }

  return lines;
}

export async function PATCH(request: NextRequest) {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)

  const body: OrderData = await request.json().catch(() => null);
  const { id, title, cost, requestor, category, status, vendor, reason, clearApprovers, expidited } = body ?? {};

  if (typeof id !== "string" || !id.trim() ||
      [title, requestor, category, vendor].some(value => value !== undefined && (typeof value !== "string" || !value.trim())) ||
      (reason !== undefined && typeof reason !== "string")) {
    return NextResponse.json({ error: 'Invalid order details' }, { status: 400 });
  }

  const items = body.items === undefined ? undefined : parseOrderItems(body.items);
  if (items === null) {
    return NextResponse.json({ error: 'Invalid order items' }, { status: 400 });
  }

  const actor = await getOrderActor(supabase);
  if (actor instanceof NextResponse) return actor;

  const editorId = actor.id;
  const updateObj: Record<string, unknown> = {};

  if (title !== undefined) updateObj.requestName = title;
  if (requestor !== undefined) updateObj.requestor = requestor;
  if (category !== undefined) updateObj.catagory = category;
  if (vendor !== undefined) updateObj.vendor = vendor;
  if (reason !== undefined) updateObj.reason = reason;
  if (expidited !== undefined) updateObj.expidited = expidited;

  if (status === undefined && items === undefined && cost === undefined && Object.keys(updateObj).length === 0) {
    return NextResponse.json({ error: 'no updates found' }, { status: 400 });
  }

  const { data: existing, error: existingError } = await supabase
    .from("order_records")
    .select("*")
    .eq('purchaseID', id)
    .maybeSingle();

  if (existingError) {
    return NextResponse.json({ error: existingError.message }, { status: 500 });
  }

  if (!existing) {
    return NextResponse.json({ error: 'No purchase found with that id' }, { status: 404 });
  }

  if (requestor !== undefined && requestor !== existing.requestor && !isOrderAdmin(actor.role)) {
    return NextResponse.json({ error: "Cannot reassign this order" }, { status: 403 });
  }

  if (status !== undefined) {
    if (!canEditStatus(existing.status, status, actor.role, editorId === existing.requestor)) {
      return NextResponse.json({ error: "Status change not permitted" }, { status: 403 });
    }
    updateObj.status = status;
  }

  const markingReceived = existing.status === "purchased" && status === "recived" &&
    items === undefined && cost === undefined &&
    Object.keys(updateObj).every((field) => field === "status" || field === "reason");

  if (isPurchasedOrder(existing.status) && !markingReceived) {
    return NextResponse.json({ error: "This order can no longer be edited after purchase" }, { status: 409 });
  }

  const editingDetails = [title, requestor, category, vendor, items, cost].some(value => value !== undefined);
  if (editingDetails && !canEditOrderDetails(existing.status)) {
    return NextResponse.json({ error: "Only pending or approved orders can be edited" }, { status: 409 });
  }
  if (editingDetails && status !== undefined) {
    return NextResponse.json({ error: "Save order edits separately from status changes" }, { status: 400 });
  }

  if (items === undefined && cost !== undefined && cost !== getCost(existing.items)) {
    return NextResponse.json({ error: "Order cost must match the items" }, { status: 400 });
  }
  let nextCost = cost;
  let itemsChanged = false;
  if (items !== undefined) {
    // Match by ID to preserve comments when an older client omits them.
    const existingItems = (existing.items ?? []) as OrderItem[];
    const remaining = new Map(existingItems.map((item) => [item.id, item]));
    const mergedItems = items.map((item) => {
      const previous = remaining.get(item.id);
      remaining.delete(item.id);
      const merged = { ...item, comments: item.comments ?? previous?.comments };
      if (!previous || previous.ItemName !== merged.ItemName ||
          previous.ItemCost !== merged.ItemCost || previous.ItemQuantity !== merged.ItemQuantity ||
          previous.ItemLink !== merged.ItemLink) {
        itemsChanged = true;
      }
      return merged;
    });
    itemsChanged ||= remaining.size > 0 || existingItems.length !== items.length;
    updateObj.items = mergedItems;
    nextCost = getCost(mergedItems);
  }

  if (nextCost !== undefined) {
    if (!Number.isFinite(nextCost) || nextCost < 0) {
      return NextResponse.json({ error: "Invalid order cost" }, { status: 400 });
    }
    updateObj.cost = nextCost;
  }

  if (nextCost !== undefined && (itemsChanged || nextCost !== existing.cost || clearApprovers === true)) {
    const ownOrder = editorId === existing.requestor && (requestor === undefined || requestor === editorId);
    updateObj.approvers = generateApprovers(nextCost, editorId, ownOrder ? actor.role : null);
    updateObj.status = "needsAproval";
  }

  // Keep expedite attribution separate from the required purchasing approvals.
  const existingApprovers: OrderRecord["approvers"] = Array.isArray(existing.approvers) ? existing.approvers : [];
  const expediteApprover = existingApprovers.find(
    (approver) => approver.requiredRole === "programDirector"
  );

  if (expidited !== undefined) {
    const canDecide = actor.role === "programDirector" || actor.role === "teamAdministrator";
    const allowed = expidited === "requested"
      ? !existing.expidited || existing.expidited === "NULL"
      : canDecide && (expidited === "approved" || expidited === "rejected");
    if (!allowed) {
      return NextResponse.json({ error: "Expedite change not permitted" }, { status: 403 });
    }
    const approvers = (Array.isArray(updateObj.approvers) ? updateObj.approvers : existingApprovers)
      .filter((approver) => approver.requiredRole !== "programDirector");

    if (expidited === "approved") {
      if (existing.expidited === "approved" && expediteApprover) {
        approvers.push(expediteApprover);
      } else {
        approvers.push({
          requiredRole: "programDirector",
          approved: true,
          approver: editorId,
        });
      }
    }

    updateObj.approvers = approvers;
  } else if (Array.isArray(updateObj.approvers) && existing.expidited === "approved" && expediteApprover) {
    // Editing items can reset required approvals without clearing the expedite.
    updateObj.approvers.push(expediteApprover);
  }

  const previousCategory: string | null = existing.catagory ?? null;

  if (typeof category === 'string' && category !== previousCategory) {
    const { data: budgetRow, error: budgetError } = await supabase
      .from('budget')
      .select('categoryID, enabled')
      .eq('categoryID', category)
      .maybeSingle();

    if (budgetError) {
      return NextResponse.json({ error: budgetError.message }, { status: 500 });
    }

    if (!budgetRow) {
      return NextResponse.json({ error: 'Unknown budget category' }, { status: 400 });
    }

    if (!budgetRow.enabled) {
      return NextResponse.json({ error: 'Budget category is disabled' }, { status: 400 });
    }
  }

  const { data: updatedPurchase, error } = await saveOrder(existing.purchaseID, existing.revision, updateObj);

  if (error) {
    if (error.code === '42501') {
      return NextResponse.json({ error: 'Auth Error - Acess Denied' }, { status: 403 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (!updatedPurchase) {
    return NextResponse.json({ error: 'Order changed, try again' }, { status: 409 });
  }

  after(async () => {
    const threadTs: string | null = existing["slack-thread-id"] ?? null;

    try {
      let cachedEditorMention: string | null = null;

      async function getEditorMention(): Promise<string> {
        if (cachedEditorMention) return cachedEditorMention;

        const { data: userRow } = await supabase
          .from('users')
          .select('name, slack_userid:slackUserId')
          .eq('uuid', editorId)
          .maybeSingle();

        const slackUserId = userRow?.slack_userid?.trim() || null;
        cachedEditorMention = slackUserId ? `<@${slackUserId}>` : escapeSlack(userRow?.name ?? "Someone");
        return cachedEditorMention;
      }

      const expiditeChanged = updateObj.expidited !== undefined && updateObj.expidited !== existing.expidited;
      const expiditeTransition = expiditeChanged ? String(updateObj.expidited) : null;

      if (expiditeTransition === "requested") {
        const mention = await getEditorMention();
        await postSlackThreadReply(`${mention} has requested this order to be expedited <@${purchaserSlackID}>.`, threadTs);
      } else if (expiditeTransition === "approved") {
        const mention = await getEditorMention();
        await postSlackThreadReply(`${mention} has expedited this order.`, threadTs);
      } else if (expiditeTransition === "rejected") {
        const mention = await getEditorMention();
        await postSlackThreadReply(`${mention} has marked this order as expedited rejected.`, threadTs);
      }

      const statusChanged = updateObj.status !== undefined && updateObj.status !== existing.status;
      const statusTransition = statusChanged ? String(updateObj.status) : null;
      const statusReasonText = reason !== undefined ? reason : existing.reason;

      if (statusTransition === "rejected") {
        const mention = await getEditorMention();
        const message = statusReasonText
          ? `${mention} rejected this order: ${escapeSlack(String(statusReasonText))}`
          : `${mention} rejected this order.`;
        await postSlackThreadReply(message, threadTs);
      } else if (statusTransition === "onHold") {
        const mention = await getEditorMention();
        const message = statusReasonText
          ? `${mention} put this order on hold: ${escapeSlack(String(statusReasonText))}`
          : `${mention} put this order on hold.`;
        await postSlackThreadReply(message, threadTs);
      } else if (statusTransition === "recived") {
        const mention = await getEditorMention();
        const message = statusReasonText
          ? `${mention} marked this order as received: ${escapeSlack(String(statusReasonText))}`
          : `${mention} marked this order as received.`;
        await postSlackThreadReply(message, threadTs);
      }

      const bullets: string[] = [];

      if (updateObj.requestName !== undefined && updateObj.requestName !== existing.requestName) {
        bullets.push(`Order Name: ${escapeSlack(String(updateObj.requestName))}`);
      }
      if (updateObj.catagory !== undefined && updateObj.catagory !== existing.catagory) {
        bullets.push(`Budget Category: ${escapeSlack(String(updateObj.catagory))}`);
      }
      if (updateObj.vendor !== undefined && updateObj.vendor !== existing.vendor) {
        bullets.push(`Vendor: ${escapeSlack(String(updateObj.vendor))}`);
      }
      if (updateObj.reason !== undefined && updateObj.reason !== existing.reason && statusTransition === null) {
        bullets.push(`Reason: ${escapeSlack(String(updateObj.reason))}`);
      }
      if (updateObj.expidited !== undefined && updateObj.expidited !== existing.expidited && expiditeTransition === null) {
        bullets.push(`Expedited: ${escapeSlack(String(updateObj.expidited))}`);
      }
      if (updateObj.cost !== undefined && updateObj.items === undefined && updateObj.cost !== existing.cost) {
        bullets.push(`Cost: ${currency.format(Number(updateObj.cost))}`);
      }
      if (updateObj.items !== undefined) {
        const newItems = updateObj.items as OrderItem[];
        const oldItems = (existing.items ?? []) as OrderItem[];
        const itemLines = diffItems(oldItems, newItems);
        bullets.push(...itemLines);
      }

      if (bullets.length > 0) {
        const editorMention = await getEditorMention();
        const orderName = escapeSlack(String(updateObj.requestName ?? existing.requestName ?? "this order"));

        const message = [
          `${editorMention} edited ${orderName},`,
          ...bullets.map((bullet) => `• ${bullet}`),
        ].join("\n");

        await postSlackThreadReply(message, threadTs);
      }
    } catch (err) {
      console.error("Slack thread notification failed:", err);
    }

    if (threadTs) {
      try {
        const mergedItems = (updateObj.items ?? existing.items ?? []) as OrderItem[];
        const mergedCost = updateObj.cost !== undefined ? Number(updateObj.cost) : Number(existing.cost ?? getCost(mergedItems));
        const mergedTitle = String(updateObj.requestName ?? existing.requestName ?? "Purchase Request");
        const mergedVendor = String(updateObj.vendor ?? existing.vendor ?? "");
        const mergedCategory = String(updateObj.catagory ?? existing.catagory ?? "");
        const mergedStatus = String(updateObj.status ?? existing.status ?? "needsAproval");
        const mergedExpidited = String(updateObj.expidited ?? existing.expidited ?? "NULL");

        const { data: userRow } = await supabase
          .from('users')
          .select('name, slack_userid:slackUserId')
          .eq('uuid', updatedPurchase.requestor)
          .maybeSingle();

        const requesterMention = userRow?.slack_userid
          ? `<@${userRow.slack_userid.trim()}>`
          : escapeSlack(userRow?.name ?? "Unknown user");

        const requestedDate = new Date(existing.createdAt).toLocaleDateString("en-US", {
          timeZone: "America/Chicago",
        });

        const blocks = buildSlackBlocks({
          title: mergedTitle,
          requesterMention,
          requestedDate,
          items: mergedItems,
          totalCost: mergedCost,
          vendor: mergedVendor,
          category: mergedCategory,
          status: mergedStatus,
          expidited: mergedExpidited,
        });

        await updateSlackMessage(
          threadTs,
          blocks,
          `Purchase request: ${mergedTitle} (${currency.format(mergedCost)})`
        );
      } catch (err) {
        console.error("Slack main message update failed:", err);
      }
    }
  });

  return NextResponse.json(
    { message: 'Success' },
    { status: 200 }
  );
}
