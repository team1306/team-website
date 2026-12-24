import { currency, escapeSlack } from "./slackFormatting";

export interface ItemData {
    id: string;
    ItemName: string;
    ItemCost: number;
    ItemQuantity: number;
    ItemLink: string;
    comments?: string;
    ordered?: boolean;
}

export function getCost(items: Pick<ItemData, "ItemCost" | "ItemQuantity">[]): number {
    return items.reduce((total, item) => total + item.ItemCost * item.ItemQuantity, 0);
}

export function bulkPurchase(existing: ItemData[], orderedItemIds: string[], feeShare?: number) {
    const ordered = new Set(orderedItemIds);
    const items = existing.map(item => ({
        ...item,
        ordered: ordered.has(item.id) || (item.ordered ?? false),
    }));
    const allOrdered = items.length > 0 && items.every(item => item.ordered);
    return { items, allOrdered, cost: getCost(items) + (feeShare ?? 0) };
}

export function diffItems(oldItems: ItemData[], newItems: ItemData[]): string[] {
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
    if ((old.comments ?? "") !== (item.comments ?? "")) {
      changes.push("note updated");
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
