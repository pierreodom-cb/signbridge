import type { Metadata } from "next";
import { Suspense } from "react";
import Hud from "./Hud";

export const metadata: Metadata = { title: "SignBridge captions" };

export default function HudPage() {
  return (
    <Suspense fallback={<div className="fixed inset-0 z-50 bg-black" />}>
      <Hud />
    </Suspense>
  );
}
