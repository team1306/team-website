export const purchaserSlackID = "U07CRE78LKC";
export const autoExpeditieVendor = "amazon";

export function budgetHue({ totalBudget, totalSpent }: { totalBudget: number; totalSpent: number }): number {
    if (totalBudget <= 0) return 220;
    const percent = (totalSpent / totalBudget) * 100;
    if (percent >= 100) return 0;
    if (percent >= 75) return 20;
    if (percent >= 50) return 50;
    return 120;
}