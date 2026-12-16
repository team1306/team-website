import { chicagoOrderDate } from "./orderingDate";
import { isAmazonVendor } from "@/lib/orderPolicy";
export interface SlackItemData {
    id: string;
    ItemName: string;
    ItemCost: number;
    ItemQuantity: number;
    ItemLink: string;
}

export const MAX_ITEM_ROWS = 38;

export const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function escapeSlack(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function isHttpUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return url.protocol === "http:" || url.protocol === "https:";
    } catch {
        return false;
    }
}

const STATUS_LABELS: Record<string, { status: string; ordering: string }> = {
    needsAproval: { status: "Needs Approval", ordering: "Awaiting Approval" },
    approved: { status: "Approved", ordering: "Ready to Order" },
    purchased: { status: "Purchased", ordering: "Purchased" },
    selfPurchased: { status: "Self Purchased", ordering: "Self Purchased" },
    recived: { status: "Received", ordering: "Received" },
    onHold: { status: "On Hold", ordering: "On Hold" },
    rejected: { status: "Rejected", ordering: "Rejected" },
};

export function labelsForStatus(status: string): { status: string; ordering: string } {
    if (STATUS_LABELS[status]) return STATUS_LABELS[status];
    const fallback = status.charAt(0).toUpperCase() + status.slice(1);
    return { status: fallback, ordering: fallback };
}

function labelsForBlocks(status: string, expidited: string, vendor: string, timestamp: Date): { status: string; ordering: string } {
    const base = STATUS_LABELS[status] || { status: "Unknown Status", ordering: "Unknown" };

    if (status !== "approved") {
        return base;
    }

    if (isAmazonVendor(vendor)) {
        return { status: base.status, ordering: "Ready to Order" };
    }

    if (expidited === "approved") {
        return { status: base.status, ordering: "Expidited" };
    }

    const { isOrderingDay, date } = chicagoOrderDate(timestamp);
    if (isOrderingDay) {
        return { status: base.status, ordering: "Ready to Order" };
    }

    return { status: base.status, ordering: `Can Be Ordered ${date}` };
}

export function formatSlackBlocks(params: {
    title: string;
    requesterMention: string;
    requestedDate: string;
    items: SlackItemData[];
    totalCost: number;
    vendor: string;
    category: string;
    status: string;
    expidited: string;
}, timestamp: Date) {

    const { title, requesterMention, requestedDate, items, totalCost, vendor, category, status, expidited } = params;
    const { status: statusLabel, ordering: orderingLabel } = labelsForBlocks(status, expidited, vendor, timestamp);

    const shownItems = items.slice(0, MAX_ITEM_ROWS);
    const hiddenCount = items.length - shownItems.length;

    const itemBlocks = shownItems.map((item, index) => {
        const block: Record<string, unknown> = {
            type: "section",
            fields: [
                { type: "mrkdwn", text: `*${escapeSlack(item.ItemName)}* ×${item.ItemQuantity}` },
                { type: "mrkdwn", text: `*${currency.format(item.ItemCost * item.ItemQuantity)}*` },
            ],
        };

        if (item.ItemLink && isHttpUrl(item.ItemLink)) {
            block.accessory = {
                type: "button",
                text: { type: "plain_text", text: "Open Link" },
                url: item.ItemLink,
                action_id: `open_item_${index + 1}`,
            };
        }
        return block;
    });

    if (hiddenCount > 0) {
        itemBlocks.push({
            type: "context",
            elements: [{ type: "mrkdwn", text: `+${hiddenCount} more item${hiddenCount === 1 ? "" : "s"} not shown` }],
        });
    }

    return [
        { type: "markdown", text: `# ${title}` },
        {
            type: "section",
            text: { type: "mrkdwn", text: `*Requested By* ${requesterMention} on ${requestedDate}` },
        },
        { type: "divider" },
        ...itemBlocks,
        { type: "markdown", text: `### Total Cost: ${currency.format(totalCost)}` },
        { type: "divider" },
        {
            type: "section",
            fields: [
                { type: "mrkdwn", text: `*Status*\n${statusLabel}` },
                { type: "mrkdwn", text: `*Ordering*\n${orderingLabel}` },
            ],
        },
        {
            type: "section",
            fields: [
                { type: "mrkdwn", text: `*Vendor*\n${escapeSlack(vendor)}` },
                { type: "mrkdwn", text: `*Budget*\n${escapeSlack(category)}` },
            ],
        },
    ];
}
