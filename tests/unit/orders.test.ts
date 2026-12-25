import { expect, test } from "vitest";
import { getCost, bulkPurchase, diffItems } from "@/lib/orderItems";
import { isValidLink, validateItem } from "@/lib/itemValidation";
import { isAmazonVendor } from "@/lib/orderPolicy";
import { chicagoOrderDate, localOrderDate } from "@/lib/orderingDate";
import { item } from "./item";

const second = { ...item, id: "2", ItemCost: 0.1, ItemQuantity: 3 };

test("item totals multiply quantities without rounding each purchase", () => {
    expect(getCost([])).toBe(0);
    expect(getCost([item, second])).toBeCloseTo(2.8);
    expect(getCost([second])).toBe(0.1 * 3);
    expect(getCost([{ ...item, ItemCost: 1.234 }])).toBe(2.468);
});

test("partial ordering charges all lines and one fee without mutating the original", () => {
    const partial = bulkPurchase([item, second], ["2"], 1.5);
    expect(partial.allOrdered).toBe(false);
    expect(partial.cost).toBeCloseTo(4.3);
    expect(partial.items.map(i => i.ordered)).toEqual([false, true]);
    expect(item.ordered).toBeUndefined();
    const complete = bulkPurchase(partial.items, ["1", "1"]);
    expect(complete.allOrdered).toBe(true);
    expect(complete.cost).toBeCloseTo(2.8);
    expect(bulkPurchase([], [])).toEqual({ items: [], allOrdered: false, cost: 0 });
});

test("item changes are keyed by ID and escape names", () => {
    expect(diffItems([item, second], [second, item])).toEqual([]);
    expect(diffItems([second], [item])).toEqual(["Added Bolt (qty 2, $1.25)", "Removed Bolt"]);
    const edited = { ...item, ItemName: "A&B", ItemQuantity: 3, ItemCost: 2, ItemLink: "" };
    expect(diffItems([item], [edited])).toEqual([
        'Edited A&amp;B: name "Bolt" → "A&amp;B", qty 2 → 3, cost $1.25 → $2.00, link updated',
    ]);
});

test("note changes are reported without including the note text", () => {
    const noted = { ...item, comments: "Use the long one" };
    expect(diffItems([item], [noted])).toEqual(["Edited Bolt: note updated"]);
    expect(diffItems([noted], [item])).toEqual(["Edited Bolt: note updated"]);
    expect(diffItems([item], [{ ...item, comments: "" }])).toEqual([]);
});

test.each(["http://example.com", " https://example.com/path "])("valid item link %s", link => {
    expect(validateItem("Bolt", 0.01, 1, link)).toEqual({});
});

test.each(["", "bad", "ftp://example.org", "https://localhost", "http://.host", "https://host."])(
    "invalid item link %s", link => expect(isValidLink(link)).toBe(false),
);

test.each([0, -1, Infinity, NaN])("invalid cost %s", cost => {
    expect(validateItem("Bolt", cost, 1, item.ItemLink)).toEqual({ cost: "Enter a positive cost" });
});

test.each([0, -2, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN])("invalid quantity %s", qty => {
    expect(validateItem("Bolt", 1, qty, item.ItemLink)).toEqual({ quantity: "Enter a positive whole number" });
});

test("a blank item name fails independently", () => {
    expect(validateItem("  ", 1, 1, item.ItemLink)).toEqual({ name: "Item name is invalid" });
});

test.each(["", "   "])("a missing item link prompts for a link (%j)", link => {
    expect(validateItem("Bolt", 1, 1, link)).toEqual({ link: "Add a link" });
});

test("an invalid link fails independently", () => {
    expect(validateItem("Bolt", 1, 1, "bad")).toEqual({ link: "Link is invalid" });
});

test("validation reports all invalid fields together", () => {
    expect(validateItem("  ", 1, 0, "bad")).toEqual({
        quantity: "Enter a positive whole number", name: "Item name is invalid", link: "Link is invalid",
    });
});

test.each(["Amazon", " AMAZON ", "amazon"])("recognizes %s", vendor => expect(isAmazonVendor(vendor)).toBe(true));
test.each(["", "Amazon.com", "Amazon Business", "Other"])("rejects %s", vendor => expect(isAmazonVendor(vendor)).toBe(false));

test.each([
    ["2025-12-29T12:00Z", "12/29/25", true],
    ["2025-12-30T12:00Z", "01/01/26", false],
    ["2026-01-01T05:59Z", "01/01/26", false],
    ["2026-01-01T06:00Z", "01/01/26", true],
    ["2026-01-31T18:00Z", "02/02/26", false],
    ["2026-06-01T04:59Z", "06/01/26", false],
    ["2026-06-01T05:00Z", "06/01/26", true],
] as const)("Chicago calendar at %s", (instant, date, isOrderingDay) => {
    expect(chicagoOrderDate(new Date(instant))).toEqual({ date, isOrderingDay });
});

test("purchase card uses the local calendar", () => {
    expect(localOrderDate(new Date(2026, 0, 30, 23))).toBe("02/02/26");
});
