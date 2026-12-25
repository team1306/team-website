import { expect, test } from "vitest";
import { escapeCell, formatItems } from "@/lib/csv";
import { approvalRoleLabel, getRemainingApprovers } from "@/lib/roles";
import { escapeSlack, formatSlackBlocks, isHttpUrl, labelsForStatus, MAX_ITEM_ROWS } from "@/lib/slackFormatting";
import { cn } from "@/lib/utils";
import { item } from "./item";

test.each([
    [null, ""], [undefined, ""], [0, "0"], ["a,b", '"a,b"'], ['a"b', '"a""b"'],
    ["a\nb", '"a\nb"'], ["\rvalue", '"\'\rvalue"'],
] as const)("CSV field %j", (value, expected) => expect(escapeCell(value)).toBe(expected));

test.each(["=", "+", "-", "@", "\t"])("quotes formula prefix %s", prefix => {
    expect(escapeCell(prefix + "value")).toBe("'" + prefix + "value");
});

test("CSV items include quantities, unit prices and defaults", () => {
    expect(formatItems(null)).toBe("");
    expect(formatItems([item, {}])).toBe("Bolt x2 ($1.25 ea); Unnamed x1");
});

test.each([
    ["mentorLead", "Lead Mentor"], ["mentor", "Mentor"], ["studentLead", "Student Lead"],
    ["president", "President"], ["programDirector", "Program Director"],
    ["nProgramDirector", "Expedite (Program Director)"], ["unknown", undefined],
] as const)("approval label for %s", (role, label) => expect(approvalRoleLabel(role)).toBe(label));

test("pending notices list only outstanding roles in slot order", () => {
    expect(getRemainingApprovers(null)).toEqual([]);
    expect(getRemainingApprovers([
        { requiredRole: "studentLead", approved: true },
        { requiredRole: "mentorLead", approved: false },
        { requiredRole: "programDirector", approved: false },
    ])).toEqual(["Lead Mentor", "Program Director"]);
});

test("Slack escapes reserved characters and restricts link protocols", () => {
    expect(escapeSlack("<a>&")).toBe("&lt;a&gt;&amp;");
    expect(isHttpUrl("http://example.org")).toBe(true);
    expect(isHttpUrl("ftp://example.org")).toBe(false);
    expect(isHttpUrl("bad")).toBe(false);
    expect(labelsForStatus("recived").status).toBe("Received");
    expect(labelsForStatus("needsAproval").ordering).toBe("Awaiting Approval");
    expect(labelsForStatus("custom")).toEqual({ status: "Custom", ordering: "Custom" });
});

const order = {
    title: "Parts", requesterMention: "Sam", requestedDate: "01/01/26",
    items: [item], totalCost: 2.5, vendor: "Other", category: "Build", status: "approved", expidited: "",
};
const tuesday = new Date("2026-01-06T18:00Z");

function expectOrderingLabel(blocks: ReturnType<typeof formatSlackBlocks>, label: string) {
    expect(blocks).toContainEqual(expect.objectContaining({
        fields: expect.arrayContaining([expect.objectContaining({ text: "*Ordering*\n" + label })]),
    }));
}

test.each([
    ["approved", "Other", "", "Can Be Ordered 01/08/26"],
    ["approved", "Amazon", "", "Ready to Order"],
    ["approved", "Other", "approved", "Expidited"],
    ["needsAproval", "Amazon", "", "Awaiting Approval"],
    ["other", "Other", "", "Unknown"],
])("ordering label for %s %s %s", (status, vendor, expidited, expected) => {
    const blocks = formatSlackBlocks({ ...order, status, vendor, expidited }, tuesday);
    expectOrderingLabel(blocks, expected);
});

test("ordering day and item buttons", () => {
    const items = [item, { ...item, ItemLink: "bad" }, { ...item, ItemLink: "" }];
    const blocks = formatSlackBlocks({ ...order, items }, new Date("2026-01-08T18:00Z"));
    expectOrderingLabel(blocks, "Ready to Order");
    expect(blocks.filter(block => "accessory" in block)).toMatchObject([
        { accessory: { url: item.ItemLink, action_id: "open_item_1" } },
    ]);
});

test.each([[38, ""], [39, "+1 more item not shown"], [40, "+2 more items not shown"]] as const)(
    "Slack item limit with %i lines", (length, text) => {
        const blocks = formatSlackBlocks({ ...order, items: Array.from({ length }, () => item) }, tuesday);
        expect(blocks.filter(block => "accessory" in block)).toHaveLength(MAX_ITEM_ROWS);
        const context = blocks.find(block => block.type === "context");
        if (text) expect(context).toMatchObject({ elements: [{ text }] });
        else expect(context).toBeUndefined();
    },
);

test("conditional classes and later Tailwind overrides", () => {
    expect(cn("p-2", false, { hidden: false, flex: true }, "p-4")).toBe("flex p-4");
});
