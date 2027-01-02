import type { ComponentProps } from "react";
import NextLink from "next/link";

// The link for everything inside the signed-in app. Next loads the page behind
// every link on screen ahead of a tap; here each of those is a server render
// that can wake a fresh server (about a second of CPU), and Today alone asked
// for a dozen. Vercel's free plan allows about 8 minutes of CPU a day, so
// pages load when they're tapped. Pass `prefetch` to opt a link back in.
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />;
}
