import { NextRequest, NextResponse } from "next/server";
import { createClient } from "../../../../../utils/supabase/server";
import { cookies } from 'next/headers'
import { recalculateCategorySpent } from "@/lib/budget";
import { currency, escapeSlack, getCost, buildSlackBlocks, updateSlackMessage, postSlackThreadReply } from "@/lib/slack";
import { isPurchasedOrder } from "@/lib/orderPolicy";

export interface RequestInfo {
  id: string;
  status: string;
}

interface ItemData {
  id: string;
  ItemName: string;
  ItemCost: number;
  ItemQuantity: number;
  ItemLink: string;
}

export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    const body: RequestInfo = await request.json();
    const { id, status } = body;

    const { data: existing, error: lookupError } = await supabase
      .from('purchases')
      .select('status')
      .eq('purchaseID', id)
      .maybeSingle();

    if (lookupError) {
      return NextResponse.json({ error: lookupError.message }, { status: 500 });
    }
    if (!existing) {
      return NextResponse.json({ error: 'No purchase found with that id' }, { status: 404 });
    }
    if (isPurchasedOrder(existing.status)) {
      return NextResponse.json({ error: 'Status overrides are unavailable after purchase' }, { status: 409 });
    }

    const update = supabase
      .from('purchases')
      .update({ status })
      .eq('purchaseID', id);

    const matchingStatus = existing.status === null
      ? update.is('status', null)
      : update.eq('status', existing.status);
    const { data, error } = await matchingStatus.select();

    if (error) {
      console.error(error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!data || data.length === 0) {
      return NextResponse.json({ error: 'Unable to update this order. Refresh and try again.' }, { status: 409 });
    }

    const budgetError = await recalculateCategorySpent(data.map((row) => row.catagory));
    if (budgetError) {
      console.error('Failed to update budget spent:', budgetError);
    }

    const purchase = data[0] as Record<string, any>;
    const threadTs: string | null = purchase["slack-thread-id"] ?? null;

    if (threadTs) {
      try {
        const items = (purchase.items ?? []) as ItemData[];
        const title = String(purchase.requestName ?? "Purchase Request");
        const vendor = String(purchase.vendor ?? "");
        const category = String(purchase.catagory ?? "");
        const cost = purchase.cost !== undefined && purchase.cost !== null
          ? Number(purchase.cost)
          : getCost(items);

        const { data: requesterRow } = await supabase
          .from('users')
          .select('name, slack_userid')
          .eq('user_id', purchase.requestor)
          .maybeSingle();

        const requesterMention = requesterRow?.slack_userid
          ? `<@${requesterRow.slack_userid.trim()}>`
          : escapeSlack(requesterRow?.name ?? "Unknown user");

        const requestedDate = new Date(Number(id) * 1000).toLocaleDateString("en-US", {
          timeZone: "America/Chicago",
        });

        const blocks = buildSlackBlocks({
          title,
          requesterMention,
          requestedDate,
          items,
          totalCost: cost,
          vendor,
          category,
          status,
          expidited: String(purchase.expidited ?? "NULL"),
        });

        await updateSlackMessage(
          threadTs,
          blocks,
          `Purchase request: ${title} (${currency.format(cost)})`
        );

        if (status === "selfPurchased") {
          const { data: authData } = await supabase.auth.getUser();
          const purchaserUserId = authData?.user?.id;

          let reply = "Order was marked as Self-Purchased.";

          if (purchaserUserId) {
            const { data: purchaserRow } = await supabase
              .from('users')
              .select('slack_userid')
              .eq('user_id', purchaserUserId)
              .maybeSingle();

            const slackUserId = purchaserRow?.slack_userid?.trim();
            if (slackUserId && /^[UW][A-Z0-9]+$/.test(slackUserId)) {
              reply = `Purchased by <@${slackUserId}>`;
            }
          }

          await postSlackThreadReply(reply, threadTs);
        }
      } catch (err) {
        console.error("Slack main message update failed:", err);
      }
    }

    return NextResponse.json({
      status: 200,
      ...(budgetError ? { budgetWarning: budgetError } : {}),
    });

  } catch (err) {
    console.error('Unhandled error in /api/setStatus:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
