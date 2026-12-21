import { ImageResponse } from "next/og";

// The picture a shared aucosto.com link shows. The strip is made-up data, like
// the drawn previews on the landing page.
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Aucosto. Know where your day actually went.";

// Hours of a waking day: colour and length. null = nothing recorded.
const strip: Array<[string | null, number]> = [
  ["#EF4444", 1],
  [null, 0.3],
  ["#8B5CF6", 0.5],
  ["#10B981", 4.25],
  ["#F59E0B", 0.75],
  ["#10B981", 4],
  [null, 0.75],
  ["#EF4444", 0.6],
  [null, 0.9],
  ["#3B82F6", 1.5],
];

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 80,
          background: "#FAFAF8",
          color: "#37352F",
        }}
      >
        <div style={{ display: "flex", fontSize: 40, fontWeight: 600 }}>
          aucosto<span style={{ color: "#DE6B2A" }}>.</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 96, lineHeight: 1.05, letterSpacing: "-0.04em" }}>
          <div style={{ display: "flex" }}>Know where your</div>
          <div style={{ display: "flex" }}>
            day<span style={{ color: "#DE6B2A", margin: "0 24px" }}>actually</span>went.
          </div>
        </div>
        <div style={{ display: "flex", height: 56, borderRadius: 12, overflow: "hidden", background: "#ECEBE8" }}>
          {strip.map(([color, hours], index) => (
            <div key={index} style={{ display: "flex", flexGrow: hours, flexBasis: 0, background: color ?? "transparent" }} />
          ))}
        </div>
      </div>
    ),
    size,
  );
}
