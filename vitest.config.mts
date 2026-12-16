import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
    plugins: [tsconfigPaths()],
    test: {
        environment: "node",
        include: ["tests/unit/**/*.test.ts"],
        coverage: {
            provider: "v8",
            include: [
                "src/lib/{approvals,budgetMath,csv,itemValidation,orderItems,orderingDate,orderPolicy,roles,slackFormatting,utils}.ts",
            ],
            thresholds: { statements: 90, branches: 85 },
        },
    },
});
