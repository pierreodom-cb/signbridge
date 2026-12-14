import { ImageResponse } from "next/og";

export const alt = "SignBridge: ASL signs, approved by Deaf signers";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 80,
          background: "#0f4e57",
          color: "#ffffff",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 34, color: "#f7d033", fontWeight: 600 }}>
          American Sign Language
        </div>
        <div style={{ display: "flex", fontSize: 92, fontWeight: 700, lineHeight: 1.05, marginTop: 24 }}>
          SignBridge
        </div>
        <div style={{ display: "flex", fontSize: 44, marginTop: 20, maxWidth: 950, lineHeight: 1.25 }}>
          Watch how people sign it, region by region.
        </div>
        <div style={{ display: "flex", fontSize: 28, marginTop: 40, color: "#ffffff" }}>
          No sign is approved without a Deaf or hard-of-hearing signer.
        </div>
      </div>
    ),
    size,
  );
}
