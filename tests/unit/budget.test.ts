import { expect, test } from "vitest";
import { budgetHue } from "@/lib/budgetHue";
import {
    budgetTotals, hasCategoryInputs, remainingBudget, remainingPercent,
    SPENT_STATUSES, sumSpent, validEditedBudget,
} from "@/lib/budgetMath";

test("only the three stored spending statuses count", () => {
    expect(SPENT_STATUSES).toEqual(["purchased", "recived", "selfPurchased"]);
});

test("rounds individual rows to cents before summing", () => {
    expect(sumSpent([])).toBe(0);
    expect(sumSpent([{ cost: "1.236" }, { cost: 1.236 }, { cost: null }])).toBe(2.48);
    expect(sumSpent([{ cost: 0.1 }, { cost: 0.2 }])).toBe(0.3);
});

test("sums budgets and spending independently", () => {
    expect(budgetTotals([])).toEqual({ totalBudget: 0, totalSpent: 0 });
    expect(budgetTotals([
        { categoryBudget: 50, categorySpent: 60 },
        { categoryBudget: 30, categorySpent: 2.5 },
    ])).toEqual({ totalBudget: 80, totalSpent: 62.5 });
});

test.each([
    [200, 50, 25, 125, 63], [100, 80, 20, 0, 0], [100, 90, 20, -10, -10], [0, 0, 10, -10, 0],
])("balance for budget %s, spent %s and order %s", (budget, spent, order, balance, percent) => {
    expect(remainingBudget(budget, spent, order)).toBe(balance);
    expect(remainingPercent(budget, spent, order)).toBe(percent);
});

test.each([
    [49.99, 120], [50, 50], [50.01, 50], [74.99, 50], [75, 20], [75.01, 20],
    [99.99, 20], [100, 0], [100.01, 0],
])("budget hue at %s percent", (spent, hue) => {
    expect(budgetHue(spent, 100)).toBe(hue);
});

test("non-positive budgets use the shared default hue even with spending", () => {
    expect(budgetHue(10, 0)).toBe(220);
    expect(budgetHue(10, -1)).toBe(220);
});

test("creation requires truthy fields while editing allows zero", () => {
    expect(hasCategoryInputs("Parts", "Build", 0)).toBe(false);
    expect(hasCategoryInputs("", "Build", 1)).toBe(false);
    expect(hasCategoryInputs("Parts", "", 1)).toBe(false);
    expect(hasCategoryInputs("Parts", "Build", 1)).toBe(true);
    expect(validEditedBudget(0)).toBe(true);
    expect(validEditedBudget(1.25)).toBe(true);
    for (const invalid of [-1, Infinity, NaN]) expect(validEditedBudget(invalid)).toBe(false);
});
