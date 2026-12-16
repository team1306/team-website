export const SPENT_STATUSES = ["purchased", "recived", "selfPurchased"];

export function sumSpent(rows: { cost: number | string | null }[]) {
    const cents = rows.reduce((sum, row) => sum + Math.round(Number(row.cost ?? 0) * 100), 0);
    return cents / 100;
}

export function budgetTotals(categories: { categoryBudget: number; categorySpent: number }[]) {
    return {
        totalSpent: categories.reduce((sum, category) => sum + category.categorySpent, 0),
        totalBudget: categories.reduce((sum, category) => sum + category.categoryBudget, 0),
    };
}

export function remainingBudget(budget: number, spent: number, order: number) {
    return budget - spent - order;
}

export function remainingPercent(budget: number, spent: number, order: number) {
    return budget <= 0 ? 0 : Math.round(remainingBudget(budget, spent, order) / budget * 100);
}

export function hasCategoryInputs(name: string, phase: string, budget: number) {
    return Boolean(name && phase && budget);
}

export function validEditedBudget(amount: number) {
    return Number.isFinite(amount) && amount >= 0;
}

export function budgetHue(budget: number, spent: number, emptyHue = 220) {
    if (budget <= 0) return emptyHue;
    const percent = (spent / budget) * 100;
    if (percent >= 100) return 0;
    if (percent >= 75) return 20;
    if (percent >= 50) return 50;
    return 120;
}
