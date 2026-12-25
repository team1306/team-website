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
