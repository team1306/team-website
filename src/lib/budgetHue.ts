/** HSL hue for a budget meter or label: green, then yellow, orange and red as spending nears the budget. */
export function budgetHue(spent: number, budget: number): number {
    if (budget <= 0) return 220;
    const percent = (spent / budget) * 100;
    if (percent >= 100) return 0;
    if (percent >= 75) return 20;
    if (percent >= 50) return 50;
    return 120;
}
