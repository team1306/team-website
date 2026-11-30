export function isLocalMode() {
  return process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_TEAM_WEBSITE_NODB === "1";
}
