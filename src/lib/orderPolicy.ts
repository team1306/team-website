import { autoExpeditieVendor } from "./constants";

export function requiresTierTwoApproval(totalCost: number): boolean {
  return Math.round(totalCost * 100) > 25_000;
}

export function isAmazonVendor(vendor: string): boolean {
  return vendor.trim().toLowerCase() === autoExpeditieVendor;
}
