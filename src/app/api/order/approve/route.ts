import { chicagoOrderDate } from "@/lib/orderingDate"
import { approve } from "@/lib/approvals"
import { getOrderActor } from "@/lib/orderActor";
import { canApproveRole, isAmazonVendor } from "@/lib/orderPolicy";
import { after, NextRequest, NextResponse } from "next/server";
import { createClient } from "../../../../../utils/supabase/server";
import { cookies } from "next/headers";
import { currency, getCost, buildSlackBlocks, updateSlackMessage } from "@/lib/slack";
import { purchaserSlackID } from "@/lib/constants";

export type { Approver } from "@/lib/approvals";

export interface PurchaseApprove {
    itemID: string;
    approvalRole: string;
}

interface ItemData {
    id: string;
    ItemName: string;
    ItemCost: number;
    ItemQuantity: number;
    ItemLink: string;
}

function escapeSlack(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatRole(role: string): string {
    return role.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

function withArticle(phrase: string): string {
    return /^[aeiou]/i.test(phrase) ? `an ${phrase}` : `a ${phrase}`;
}

async function postSlackThreadReply(text: string, threadTs: string | null): Promise<void> {
    const token = process.env.SLACK_BOT_TOKEN;
    const channel = process.env.SLACK_CHANNEL_ID;

    if (!token || !channel) {
        console.error("Slack not configured: missing SLACK_BOT_TOKEN or SLACK_CHANNEL_ID");
        return;
    }

    if (!threadTs) {
        console.error("No slack-thread-id on this purchase, skipping Slack message");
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
                text,
                thread_ts: threadTs,
                unfurl_links: false,
            }),
        });

        const data = await res.json();
        if (!data.ok) {
            console.error("Slack API error:", data.error, data.response_metadata?.messages);
        }
    } catch (err) {
        console.error("Failed to post Slack reply:", err);
    }
}

export async function POST(request: NextRequest) {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    const body: PurchaseApprove = await request.json();
    const { itemID, approvalRole } = body;

    const actor = await getOrderActor(supabase);
    if (actor instanceof NextResponse) return actor;
    const approverUserId = actor.id;

    const { data: purchase, error: fetchError } = await supabase
        .from("purchases")
        .select('status, approvers, requestName, expidited, items, vendor, catagory, cost, requestor, "slack-thread-id"')
        .eq("purchaseID", itemID)
        .single();

    if (fetchError || !purchase) {
        return NextResponse.json({ error: "Purchase not found" }, { status: 404 });
    }

    const result = approve(purchase.status, purchase.approvers, approvalRole, approverUserId);
    if (result === "wrong-stage") {
        return NextResponse.json({ error: "Order is not awaiting approval" }, { status: 409 });
    }

    const total = Math.max(Number(purchase.cost), getCost(purchase.items ?? []));
    if (!canApproveRole(actor.role, approvalRole, total)) {
        return NextResponse.json({ error: "Cannot approve this role" }, { status: 403 });
    }

    if (result === "no-slot") return NextResponse.json({ error: 'role not suitable' }, { status: 400 });
    const { updatedApprovers, newStatus, allApproved } = result;

    const { data: updated, error: updateError } = await supabase
        .from("purchases")
        .update({
            approvers: updatedApprovers,
            status: newStatus,
        })
        .eq("purchaseID", itemID)
        .eq("status", purchase.status)
        .select()
        .maybeSingle();

    if (updateError) {
        return NextResponse.json({ error: "Failed to update purchase" }, { status: 500 });
    }
    if (!updated) {
        return NextResponse.json({ error: "Purchase changed, try again" }, { status: 409 });
    }

    after(async () => {
        try {
            const threadTs: string | null = purchase["slack-thread-id"] ?? null;

            const { data: userRow, error: userError } = await supabase
                .from("users")
                .select("name, slack_userid")
                .eq("user_id", approverUserId)
                .maybeSingle();

            if (userError) {
                console.error("Failed to look up approver:", userError.message);
            }

            const slackUserId = userRow?.slack_userid?.trim() || null;
            const approverMention = slackUserId
                ? `<@${slackUserId}>`
                : escapeSlack(userRow?.name ?? "Someone");

            const orderName = escapeSlack(purchase.requestName ?? "this order");
            const roleText = withArticle(formatRole(approvalRole));

            await postSlackThreadReply(
                `${approverMention} has approved ${orderName} as ${roleText}.`,
                threadTs
            );

            if (allApproved) {
                const isExpidited = purchase.expidited === "approved";

                const finalMessage = isAmazonVendor(String(purchase.vendor ?? ""))
                    ? `This order has been approved and can be ordered now, <@${purchaserSlackID}>`
                    : isExpidited
                    ? `This order has been expedited and can be ordered now <@${purchaserSlackID}>`
                    : `This order has been approved, It can be ordered on ${chicagoOrderDate(new Date()).date}`;

                await postSlackThreadReply(finalMessage, threadTs);
            }

            if (threadTs) {
                const items = (purchase.items ?? []) as ItemData[];
                const title = String(purchase.requestName ?? "Purchase Request");
                const vendor = String(purchase.vendor ?? "");
                const category = String(purchase.catagory ?? "");
                const cost = purchase.cost !== undefined && purchase.cost !== null
                    ? Number(purchase.cost)
                    : getCost(items);

                const { data: requestorRow } = await supabase
                    .from("users")
                    .select("name, slack_userid")
                    .eq("user_id", purchase.requestor)
                    .maybeSingle();

                const requesterMention = requestorRow?.slack_userid
                    ? `<@${requestorRow.slack_userid.trim()}>`
                    : escapeSlack(requestorRow?.name ?? "Unknown user");

                const requestedDate = new Date(Number(itemID) * 1000).toLocaleDateString("en-US", {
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
                    status: newStatus,
                    expidited: String(purchase.expidited ?? "NULL"),
                });

                await updateSlackMessage(
                    threadTs,
                    blocks,
                    `Purchase request: ${title} (${currency.format(cost)})`
                );
            }
        } catch (err) {
            console.error("Slack notification failed:", err);
        }
    });

    return NextResponse.json({ purchase: updated }, { status: 200 });
}
