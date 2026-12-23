import { parseOrderItems, saveOrder } from "@/lib/orderStore";
import { generateApprovers } from "@/lib/orderPolicy";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "../../../../../utils/supabase/server";
import { createServiceClient } from "../../../../../utils/supabase/service";
import { cookies } from 'next/headers'
import { currency, escapeSlack, getCost, buildSlackBlocks, postSlackMessage } from "@/lib/slack";

interface ItemData {
  id: string;
  ItemName: string;
  ItemCost: number;
  ItemQuantity: number;
  ItemLink: string;
  comments?: string;
}

export interface PurchaseCreate {
  title: string;
  requestor: string;
  category: string;
  items: ItemData[];
  vendor: string;
}

export async function POST(request: NextRequest) {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)

  const body: PurchaseCreate = await request.json().catch(() => null);
  const { title, requestor, category, vendor } = body ?? {};
  const parsedItems = parseOrderItems(body?.items);
  if (![title, requestor, category, vendor].every(value => typeof value === "string" && value.trim()) || !parsedItems) {
    return NextResponse.json({ error: 'Invalid Input' }, { status: 400 });
  }

  const { data: authData, error: authError } = await supabase.auth.getUser();
  const requestorId = authData?.user?.id;
  if (authError || !requestorId) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }
  if (requestor !== requestorId) {
    return NextResponse.json({ error: 'Requestor must match the signed-in user' }, { status: 403 });
  }

  const { data: userRow, error: userError } = await supabase
    .from('users')
    .select('role, name, slack_userid:slackUserId')
    .eq('uuid', requestorId)
    .maybeSingle();

  if (userError) {
    console.error("Failed to look up requestor:", userError.message);
    return NextResponse.json({ error: 'Failed to look up requestor' }, { status: 500 });
  }

  if (!userRow?.role) {
    return NextResponse.json({ error: 'Missing user role' }, { status: 403 });
  }

  const { data: budget, error: budgetError } = await supabase
    .from('budget')
    .select('enabled')
    .eq('categoryID', category)
    .maybeSingle();
  if (budgetError) {
    return NextResponse.json({ error: budgetError.message }, { status: 500 });
  }
  if (!budget?.enabled) {
    return NextResponse.json({ error: 'Unknown or disabled budget category' }, { status: 400 });
  }

  // Duplicated requests can carry item IDs from the source order.
  const items = parsedItems.map(item => ({ ...item, id: crypto.randomUUID() }));
  const purchaseID = String(Math.floor(Date.now() / 1000));
  const totalCost = getCost(items);
  if (!Number.isFinite(totalCost)) {
    return NextResponse.json({ error: 'Invalid order cost' }, { status: 400 });
  }

  const { data: purchase, error } = await saveOrder(purchaseID, null, {
    requestName: title,
    cost: totalCost,
    requestor: requestorId,
    catagory: category,
    status: 'needsAproval',
    items: items,
    approvers: generateApprovers(totalCost, requestorId, userRow?.role ?? null),
    vendor: vendor,
    reason: "",
  })

  if (error) {
    if (error.code === '42501') {
      return NextResponse.json({ error: 'Auth Error - Acess Denied' }, { status: 403 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (!purchase) {
    return NextResponse.json({ error: 'Order ID already in use, try again' }, { status: 409 });
  }

  try {
    const requesterMention = userRow?.slack_userid
      ? `<@${userRow.slack_userid.trim()}>`
      : escapeSlack(userRow?.name ?? "Unknown user");

    const requestedDate = new Date(purchase.createdAt).toLocaleDateString("en-US", {
      timeZone: "America/Chicago",
    });

    const blocks = buildSlackBlocks({
      title,
      requesterMention,
      requestedDate,
      items,
      totalCost,
      vendor,
      category,
      status: 'needsAproval',
      expidited: 'NULL',
    });

    const ts = await postSlackMessage(
      blocks,
      `New purchase request: ${title} (${currency.format(totalCost)})`
    );

    if (ts) {
      const { error: updateError } = await createServiceClient()
        .from('orders')
        .update({ slackThreadID: ts })
        .eq('purchaseID', purchaseID);

      if (updateError) {
        console.error("Failed to save slack-thread-id:", updateError.message);
      }
    }
  } catch (err) {
    console.error("Slack notification failed:", err);
  }

  return NextResponse.json({ message: 'Success' }, { status: 200 });
}