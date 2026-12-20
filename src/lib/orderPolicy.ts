import { autoExpeditieVendor } from "./constants";

export function isAmazonVendor(vendor: string): boolean {
  return vendor.trim().toLowerCase() === autoExpeditieVendor;
}

export function isOrderAdmin(role?: string | null): boolean {
  return role === "president" || role === "programDirector" || role === "teamAdministrator";
}

export function canEditOrderDetails(status: string | null): boolean {
  return status === "needsAproval" || status === "approved";
}

export function isPurchasedOrder(status: string | null): boolean {
  return status === "purchased" || status === "selfPurchased" || status === "recived";
}

export function generateApprovers(totalCost: number, requestorId: string, requestorRole: string | null) {
  const isTierTwo = totalCost > 250;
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

export function canEditStatus(current: string, next: string, role: string, isRequestor: boolean) {
  const reviewer = isOrderAdmin(role) || ["studentLead", "mentor", "mentorLead", "treasurer"].includes(role);
  switch (next) {
    case "rejected":
      return reviewer && (current === "needsAproval" || current === "approved");
    case "onHold":
      return (reviewer || isRequestor) && current === "needsAproval";
    case "needsAproval":
      return (reviewer || isRequestor) && current === "onHold";
    case "recived":
      return current === "purchased";
    default:
      return false;
  }
}

export function canSelfPurchase(current: string, role: string, isRequestor: boolean) {
  const eligible = isRequestor || role === "mentor" || role === "mentorLead" || isOrderAdmin(role);
  return eligible && (current === "approved" || current === "needsAproval");
}

export function canApproveRole(role: string, requiredRole: string, total: number) {
  if (role === "teamAdministrator") return ["mentor", "mentorLead", "studentLead", "president"].includes(requiredRole);
  switch (requiredRole) {
    case "mentor":
      return ["mentor", "mentorLead", "programDirector"].includes(role);
    case "mentorLead":
      return role === "mentorLead" || role === "programDirector";
    case "studentLead":
      return role === "studentLead" || (role === "president" && total <= 250);
    case "president":
      return role === "president";
    default:
      return false;
  }
}
