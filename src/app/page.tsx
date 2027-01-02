import type { Metadata } from "next";
import { Landing } from "./_landing/landing";

export const metadata: Metadata = {
  title: "Aucosto | Know where your day actually went",
};

export default function LandingPage() {
  return <Landing signedIn={false} />;
}
