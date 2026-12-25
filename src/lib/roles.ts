import type { Approver } from "./approvals";

export function approvalRoleLabel(requiredRole: string) {
    switch (requiredRole) {
        case "mentorLead":
            return "Lead Mentor";
        case "studentLead":
            return "Student Lead";
        case "mentor":
            return "Mentor";
        case "president":
            return "President";
        case "nProgramDirector":
            return "Expedite (Program Director)";
        case "programDirector":
            return "Program Director";
    }
}

const ROLE_LABELS: Record<string, string> = {
    mentorLead: "Lead Mentor",
};

function formatRole(role: string): string {
    if (ROLE_LABELS[role]) return ROLE_LABELS[role];

    return role
        .replace(/([A-Z])/g, " $1")
        .replace(/^./, (c) => c.toUpperCase())
        .trim();
}

export function getRemainingApprovers(approvers: Pick<Approver, "approved" | "requiredRole">[] | null): string[] {
    if (!Array.isArray(approvers)) return [];

    return approvers
        .filter((entry) => !entry.approved)
        .map((entry) => formatRole(entry.requiredRole));
}
