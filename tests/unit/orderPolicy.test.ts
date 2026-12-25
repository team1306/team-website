import { expect, test } from "vitest";
import {
    canApproveRole, canEditOrderDetails, canEditStatus, canSelfPurchase, isPurchasedOrder,
} from "@/lib/orderPolicy";

test.each([
    ["needsAproval", true, false],
    ["approved", true, false],
    ["onHold", false, false],
    ["rejected", false, false],
    ["purchased", false, true],
    ["selfPurchased", false, true],
    ["recived", false, true],
] as const)("edit and purchase flags for %s", (status, editable, purchased) => {
    expect(canEditOrderDetails(status)).toBe(editable);
    expect(isPurchasedOrder(status)).toBe(purchased);
});

test.each([
    ["needsAproval", "rejected", "mentor", false, true],
    ["approved", "rejected", "president", false, true],
    ["approved", "rejected", "student", true, false],
    ["needsAproval", "onHold", "student", true, true],
    ["needsAproval", "onHold", "student", false, false],
    ["onHold", "needsAproval", "student", true, true],
    ["rejected", "needsAproval", "programDirector", false, false],
    ["purchased", "recived", "student", true, true],
    ["approved", "recived", "student", true, false],
    ["needsAproval", "approved", "teamAdministrator", false, false],
] as const)("%s to %s as %s (owner %s)", (from, to, role, owner, allowed) => {
    expect(canEditStatus(from, to, role, owner)).toBe(allowed);
});

test("self-purchase requires both an eligible actor and an open order", () => {
    expect(canSelfPurchase("approved", "student", true)).toBe(true);
    expect(canSelfPurchase("approved", "student", false)).toBe(false);
    expect(canSelfPurchase("needsAproval", "mentor", false)).toBe(true);
    expect(canSelfPurchase("purchased", "mentorLead", false)).toBe(false);
    expect(canSelfPurchase("rejected", "teamAdministrator", false)).toBe(false);
});

test.each([
    ["mentor", "mentor", true],
    ["mentor", "mentorLead", false],
    ["mentorLead", "mentorLead", true],
    ["programDirector", "mentorLead", true],
    ["studentLead", "studentLead", true],
    ["president", "president", true],
    ["teamAdministrator", "president", true],
    ["teamAdministrator", "programDirector", false],
    ["student", "unknown", false],
] as const)("%s eligibility for the %s slot", (actor, slot, allowed) => {
    expect(canApproveRole(actor, slot, 251)).toBe(allowed);
});
