import { defineConfig } from "vitest/config";

export default defineConfig({
    resolve: { tsconfigPaths: true },
    test: {
        environment: "node",
        include: ["tests/unit/**/*.test.ts"],
        coverage: {
            provider: "v8",
            include: [
                "src/lib/{approvals,budgetHue,budgetMath,csv,itemValidation,orderItems,orderingDate,orderPolicy,roles,slackFormatting,utils}.ts",
            ],
            thresholds: { statements: 90, branches: 85 },
        },
    },
});
