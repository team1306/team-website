import { createServiceClient } from "../../utils/supabase/service";

export interface OrderItem {
  id: string;
  ItemName: string;
  ItemCost: number;
  ItemQuantity: number;
  ItemLink: string;
  comments?: string;
}

// The read view matches the API consumed by the existing forms and Slack jobs.
export interface OrderRecord {
  purchaseID: string;
  revision: string;
  createdAt: string;
  orderedAt: string | null;
  requestName: string;
  cost: number;
  requestor: string;
  catagory: string;
  expidited: string;
  status: string;
  vendor: string;
  reason: string | null;
  "slack-thread-id": string | null;
  vendorOrderNumber: string | null;
  items: OrderItem[];
  approvers: { approved: boolean; approver: string; requiredRole: string }[];
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function parseOrderItems(input: unknown): OrderItem[] | null {
  if (!Array.isArray(input) || !input.length) return null;
  const ids = new Set<string>();
  const items: OrderItem[] = [];
  for (const row of input) {
    if (!row || typeof row !== "object") return null;
    const { id, ItemName, ItemCost, ItemQuantity, ItemLink, comments } = row;
    if (typeof id !== "string" || !uuid.test(id) || ids.has(id.toLowerCase()) ||
        typeof ItemName !== "string" || !ItemName.trim() || typeof ItemLink !== "string" ||
        !Number.isFinite(ItemCost) || ItemCost <= 0 ||
        !Number.isInteger(ItemQuantity) || ItemQuantity <= 0 || ItemQuantity > 2147483647 ||
        (comments !== undefined && typeof comments !== "string")) return null;

    ids.add(id.toLowerCase());
    items.push({ id: id.toLowerCase(), ItemName, ItemCost, ItemQuantity, ItemLink,
      ...(comments !== undefined && { comments }) });
  }
  return items;
}

// Server-only. Routes authenticate, authorize and assemble the patch before
// passing it here. A missing result means a concurrent write won the race.
export async function saveOrder(id: string, revision: string | null, changes: Record<string, unknown>) {
  const { data, error } = await createServiceClient().rpc("save_order", {
    p_id: id, p_revision: revision, p_changes: changes,
  });
  return { data: data as OrderRecord | null, error };
}
