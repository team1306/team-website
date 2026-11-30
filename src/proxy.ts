import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "../utils/supabase/middleware";
import { isLocalMode } from "./lib/local-mode";

export async function proxy(request: NextRequest) {
  if (isLocalMode()) {
    const host = request.headers.get("host") ?? "";
    const origin = request.headers.get("origin");
    if (
      !/^(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(host) ||
      (origin !== null && origin !== `http://${host}` && origin !== `https://${host}`)
    ) {
      return new NextResponse("Local requests only", { status: 403 });
    }

    const path = request.nextUrl.pathname;
    if (path === "/login" || path === "/auth/callback") {
      return NextResponse.redirect(new URL("/", request.url));
    }
    if (/^\/api\/(?:broker|cron)(?:\/|$)/.test(path)) {
      return new NextResponse("Unavailable in local data mode", { status: 404 });
    }
    return NextResponse.next();
  }

  return await updateSession(request);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
