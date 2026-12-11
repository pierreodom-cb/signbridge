import { ImageResponse } from "next/og";

export const alt = "SignBridge: one open source of truth for the world's sign languages";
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
          background: "linear-gradient(135deg, #f7f5f0 0%, #ece8ff 100%)",
          color: "#16161a",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 34, color: "#3d4fd6", fontWeight: 600 }}>
          ASL · LSQ · LSM · BSL · LSF · Auslan · Libras
        </div>
        <div style={{ display: "flex", fontSize: 92, fontWeight: 700, lineHeight: 1.05, marginTop: 24 }}>
          SignBridge
        </div>
        <div style={{ display: "flex", fontSize: 44, marginTop: 20, maxWidth: 950, lineHeight: 1.25 }}>
          One open, community-verified source of truth for the world&apos;s sign languages.
        </div>
        <div style={{ display: "flex", fontSize: 28, marginTop: 40, color: "#55556a" }}>
          Translate · Camera recognition · Deaf culture guide · Built on Supabase
        </div>
      </div>
    ),
    size,
  );
}
