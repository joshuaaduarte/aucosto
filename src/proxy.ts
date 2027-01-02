import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import authConfig from "@/auth.config";

const { auth } = NextAuth(authConfig);

// Stamp every authorized request with x-request-id (honoring an upstream
// value if present, otherwise minting a UUID). Downstream Server Components
// read it via next/headers; getRequestLogger() binds it onto a child logger.
// Unauthorized requests redirect before this runs and don't need the id.
export default auth((req) => {
  const requestId = req.headers.get("x-request-id") ?? crypto.randomUUID();
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-request-id", requestId);
  // Always overwritten (never trusted from the client): the app layout reads
  // it to keep household partners on the tools they were given.
  requestHeaders.set("x-pathname", req.nextUrl.pathname);
  const request = { headers: requestHeaders };
  // Auth.js puts AUTH_URL's host into nextUrl; the rewrite must stay on the host
  // that was asked for, or it turns into a request to another site.
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0] ?? req.nextUrl.protocol.replace(":", "");
  const origin = `${proto}://${req.headers.get("host") ?? req.nextUrl.host}`;
  // Signed in: the landing page that says "Open Aucosto" (both are static).
  const response =
    req.nextUrl.pathname === "/" && req.auth?.user
      ? NextResponse.rewrite(new URL("/welcome", origin), { request })
      : NextResponse.next({ request });
  response.headers.set("x-request-id", requestId);
  return response;
});

export const config = {
  // Plain files skip it too: each pass costs about 20 ms of the CPU budget. Only
  // names no page can have: a page that skipped this would lose its sign-in check.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|mini-me/|sw.js$|manifest.webmanifest$|robots.txt$).*)"],
};
