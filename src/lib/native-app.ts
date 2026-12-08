// The iPhone app (docs/ios-app.md, capacitor.config.ts) is a native shell
// around the live site. It appends "AucostoApp/<n>" to the web view's user
// agent so server-rendered pages can adapt, e.g. hide Google sign-in: Google
// refuses sign-in inside an app's built-in web view ("disallowed_useragent"),
// and the redirect would land in Safari rather than the app anyway.
//
// Pure: pass it the request's User-Agent header.

export const NATIVE_APP_USER_AGENT_MARKER = "AucostoApp/";

export function isNativeAppUserAgent(userAgent: string | null | undefined): boolean {
  return typeof userAgent === "string" && userAgent.includes(NATIVE_APP_USER_AGENT_MARKER);
}
