import { autoExpeditieVendor } from "./constants";

export function isAmazonVendor(vendor: string): boolean {
  return vendor.trim().toLowerCase() === autoExpeditieVendor;
}

export function isOrderAdmin(role?: string | null): boolean {
  return role === "president" || role === "programDirector" || role === "teamAdministrator";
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
