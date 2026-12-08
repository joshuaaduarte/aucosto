import type { CapacitorConfig } from "@capacitor/cli";

// The iPhone app (docs/ios-app.md) is a native shell around the live site:
// it opens https://aucosto.com/app, so a merged PR reaches the app as soon as
// Vercel deploys it. Only native changes (plugins, icons, Info.plist) need a
// new Xcode build. `native-shell/` holds the two local pages the shell ships
// with: a fallback index and the offline screen.
const config: CapacitorConfig = {
  appId: "com.aucosto.app",
  appName: "Aucosto",
  webDir: "native-shell",
  // Lets the site tell it's running inside the app (src/lib/native-app.ts),
  // e.g. to hide Google sign-in, which Google blocks inside app web views.
  appendUserAgent: "AucostoApp/1",
  backgroundColor: "#191919",
  server: {
    // Links to any other site open in Safari, not inside the app (Capacitor's
    // default for hosts outside server.url).
    url: "https://aucosto.com/app",
    // Shown when the site can't load (no connection).
    errorPath: "offline.html",
  },
  ios: {
    // The site already pads for the notch and home bar (viewport-fit=cover +
    // safe-area variables in globals.css).
    contentInset: "never",
  },
};

export default config;
