// Where Mini Josh's 3D files are, and which version of each. The version is
// part of the address, so a browser can keep a file for good and still gets the
// new one the day the art changes. mini-me-art.json is written by
// scripts/mini-me-footprints.mjs (run it after any art rebuild); a test checks it.

import versions from "./mini-me-art.json";

/** The address of `public/mini-me/<name>.glb`. */
export function artUrl(name: string): string {
  const version = (versions as Record<string, string>)[name];
  return `/mini-me/${name}.glb${version ? `?v=${version}` : ""}`;
}
