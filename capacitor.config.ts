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
    // The whole site is the app's origin. Capacitor (iOS) treats any URL that
    // doesn't START with server.url as external and hands it to Safari, so
    // server.url must be the bare origin: with ".../app" here, the 307 to
    // /login left the app (and the cancelled load showed the offline page).
    // Links to any other site still open in Safari.
    url: "https://aucosto.com/",
    // Open on the hub rather than the marketing page. Capacitor also requires
    // native-shell/app/index.html to exist for this (a never-shown fallback).
    appStartPath: "app",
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
