// The landing page for someone already signed in, shown at `/` (src/proxy.ts).
import type { Metadata } from "next";
import { Landing } from "../_landing/landing";

export const metadata: Metadata = {
  title: "Aucosto | Know where your day actually went",
  robots: { index: false },
  alternates: { canonical: "/" },
};

export default function WelcomePage() {
  return <Landing signedIn={true} />;
}
