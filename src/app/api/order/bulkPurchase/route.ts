import { saveOrder } from "@/lib/orderStore";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "../../../../../utils/supabase/server";
import { cookies } from 'next/headers';

import { getOrderActor } from "@/lib/orderActor";
import { getCost, escapeSlack, type SlackItemData } from "@/lib/slack";

interface OrderUpdate {
    id: string;
    orderedItemIds: string[];
    feeShare?: number;
    orderNumber?: string;
}

export interface BulkPurchaseData {
    orders: OrderUpdate[];
}

function buildPurchasedBlocks(purchaserMention: string, orderName: string, orderNumber?: string) {
    const blocks: unknown[] = [
        {
            type: "section",
            text: { type: "mrkdwn", text: `${purchaserMention} has marked ${orderName} as purchased.` },
        },
    ];

    if (orderNumber) {
        blocks.push(
            { type: "divider" },
            { type: "markdown", text: `\n\n> Order ID: \`${orderNumber}\`` },
        );
    }

    return blocks;
}

async function postSlackThreadReply(blocks: unknown[], fallbackText: string, threadTs: string | null): Promise<void> {
    const token = process.env.SLACK_BOT_TOKEN;
    const channel = process.env.SLACK_CHANNEL_ID;

    if (!token || !channel) {
        return;
    }

    if (!threadTs) {
        return;
    }

    try {
        const res = await fetch("https://slack.com/api/chat.postMessage", {
            method: "POST",
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
                channel,
                text: fallbackText,
                blocks,
                thread_ts: threadTs,
                unfurl_links: false,
            }),
        });

        if (!(await res.json()).ok) console.error("Slack purchase reply failed");
    } catch (err) {
        console.error("Slack purchase notification failed:", err);
    }
}

export async function POST(request: NextRequest) {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    const actor = await getOrderActor(supabase);
    if (actor instanceof NextResponse) return actor;
    if (actor.role !== "programDirector" && actor.role !== "teamAdministrator") {
        return NextResponse.json({ error: "Purchase not permitted" }, { status: 403 });
    }

    const body: BulkPurchaseData | null = await request.json().catch(() => null);
    const updates = body?.orders;
    if (!Array.isArray(updates) || !updates.length || updates.some(update =>
        typeof update?.id !== "string" || !update.id.trim() ||
        !Array.isArray(update.orderedItemIds) || !update.orderedItemIds.length ||
        (update.feeShare !== undefined && (!Number.isFinite(update.feeShare) || update.feeShare < 0)) ||
        (update.orderNumber !== undefined && typeof update.orderNumber !== "string")
    )) {
        return NextResponse.json({ error: "Invalid order selection" }, { status: 400 });
    }

    const ids = updates.map((update) => update.id);
    if (new Set(ids).size !== ids.length) {
        return NextResponse.json({ error: "Duplicate order" }, { status: 400 });
    }

    const { data: existingOrders, error: fetchError } = await supabase
        .from("order_records")
        .select("*")
        .in('purchaseID', ids);

    if (fetchError) {
        return NextResponse.json({ error: fetchError.message }, { status: 500 });
    }

    const existingById = new Map((existingOrders ?? []).map((order) => [order.purchaseID, order]));
    const missing = ids.filter((id) => !existingById.has(id));

    if (missing.length > 0) {
        return NextResponse.json({ error: `Orders not found: ${missing.join(', ')}` }, { status: 404 });
    }

    if (existingOrders?.some((order) => order.status?.toLowerCase() !== 'approved')) {
        return NextResponse.json({ error: 'Orders must still be approved to record a purchase' }, { status: 409 });
    }

    for (const update of updates) {
        const items: SlackItemData[] = existingById.get(update.id)!.items;
        const selected = new Set(update.orderedItemIds);
        if (selected.size !== update.orderedItemIds.length || selected.size !== items.length ||
            !items.every(item => selected.has(item.id))) {
            return NextResponse.json({ error: "Select every item in each order" }, { status: 400 });
        }
    }

    let purchaserMention = "Someone";
    try {
        const { data: userRow } = await supabase
            .from('users')
            .select('name, slack_userid:slackUserId')
            .eq('uuid', actor.id)
            .maybeSingle();

        const slackUserId = userRow?.slack_userid?.trim();
        purchaserMention = slackUserId ? `<@${slackUserId}>` : escapeSlack(userRow?.name ?? "Someone");
    } catch (err) {
        console.error("Failed to look up purchaser for Slack notification:", err);
    }

    const results: { id: string; status: string }[] = [];
    const errors: { id: string; error: string }[] = [];
    const newlyPurchased: { threadTs: string | null; orderName: string; orderNumber?: string }[] = [];
    let hasDatabaseError = false;

    for (const update of updates) {
        const existing = existingById.get(update.id)!;
        const { data: updated, error } = await saveOrder(existing.purchaseID, existing.revision, {
            status: "purchased",
            cost: getCost(existing.items) + (update.feeShare ?? 0),
            vendorOrderNumber: update.orderNumber,
        });

        if (error) {
            hasDatabaseError = true;
            errors.push({ id: update.id, error: error.code === '42501' ? 'Auth Error - Acess Denied' : error.message });
            continue;
        }
        if (!updated) {
            errors.push({ id: update.id, error: 'Order is no longer available to purchase. Refresh and try again.' });
            continue;
        }

        results.push({ id: update.id, status: "purchased" });
        newlyPurchased.push({
            threadTs: existing["slack-thread-id"] ?? null,
            orderName: existing.requestName ?? "order",
            orderNumber: update.orderNumber,
        });
    }

    try {
        for (const order of newlyPurchased) {
            const orderName = escapeSlack(order.orderName);
            const blocks = buildPurchasedBlocks(purchaserMention, orderName, order.orderNumber);
            await postSlackThreadReply(blocks, `${purchaserMention} has marked ${orderName} as purchased.`, order.threadTs);
        }
    } catch (err) {
        console.error("Slack purchase notification failed:", err);
    }

    const failed = errors.length > 0 && results.length === 0;

    return NextResponse.json(
        {
            updated: results,
            ...(errors.length > 0 ? { errors } : {}),
            ...(failed ? { error: errors[0].error } : {}),
        },
        { status: failed ? (hasDatabaseError ? 500 : 409) : 200 }
    );
}
