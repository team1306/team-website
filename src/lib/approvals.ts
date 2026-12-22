import { getCost, type ItemData } from "./orderItems";
import { requiresTierTwoApproval } from "./orderPolicy";

export interface Approver {
    approved: boolean;
    approver: string;
    requiredRole: string;
}

export function createApprovers(totalCost: number, requestorId: string, requestorRole: string | null) {
  const isTierTwo = requiresTierTwoApproval(totalCost);
  const mentorRole = isTierTwo ? "mentorLead" : "mentor";
  const requiredRoles = isTierTwo
    ? ["studentLead", mentorRole, "president"]
    : ["studentLead", mentorRole];

  let approvalRole = requestorRole;
  if (requestorRole === "president" && !isTierTwo) {
    approvalRole = "studentLead";
  } else if (requestorRole === "mentorLead" || requestorRole === "programDirector") {
    approvalRole = mentorRole;
  }

  return requiredRoles.map((requiredRole) => {
    const approved = requiredRole === approvalRole;
    return { approved, approver: approved ? requestorId : "", requiredRole };
  });
}

export function resetApprovers(items: ItemData[]) {
  if (requiresTierTwoApproval(getCost(items))) {
    return ([
      { approverName: "", approverPicture: "", requiredRole: "studentLead", approved: false },
      { approverName: "", approverPicture: "", requiredRole: "mentorLead", approved: false },
      { approverName: "", approverPicture: "", requiredRole: "president", approved: false },
    ]);
  }
  else {
    return ([
      { approverName: "", approverPicture: "", requiredRole: "studentLead", approved: false },
      { approverName: "", approverPicture: "", requiredRole: "mentor", approved: false },
    ]);
  }
}

export function approve(status: string, approvers: Approver[], approvalRole: string, approverUserId: string) {
    if (status !== "needsAproval") return "wrong-stage";
    if (!approvers.some(a => a.requiredRole === approvalRole && !a.approved)) return "no-slot";

    const updatedApprovers = approvers.map((a) =>
        a.requiredRole === approvalRole && !a.approved
            ? { ...a, approved: true, approver: approverUserId }
            : a
    );

    const allApproved = updatedApprovers.every((a) => a.approved);
    const newStatus = allApproved ? "approved" : "needsAproval";

    return { updatedApprovers, newStatus, allApproved };
}

// Older slots and edit resets may lack an approver ID.
type StoredSlot = Omit<Approver, "approver"> & { approver?: string | null };

export function withdraw(status: string, slots: StoredSlot[] | null, approvalRole: string, userId: string) {
    if (status !== "needsAproval" && status !== "needsApproval" && status !== "approved") {
        return { error: "Approvals can't be withdrawn at this stage", status: 409 };
    }

    const approvers: StoredSlot[] = Array.isArray(slots) ? slots : [];
    const index = approvers.findIndex((a) => a.requiredRole === approvalRole);

    if (index === -1) {
        return { error: "Approval slot not found", status: 404 };
    }

    const slot = approvers[index];

    if (!slot.approved) {
        return { error: "Not currently approved", status: 409 };
    }
    if (String(slot.approver ?? "").trim() !== userId) {
        return { error: "Only the original approver can withdraw", status: 403 };
    }

    const updatedApprovers = approvers.map((a, i) =>
        i === index ? { ...a, approved: false, approver: "" } : a
    );

    const newStatus = status === "approved" ? "needsAproval" : status;

    return { updatedApprovers, newStatus };
}
