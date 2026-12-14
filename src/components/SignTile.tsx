"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { settle } from "@/lib/clip";

/** The moment of a clip shown while it's still: mid-sign, so a signer can recognize it without playing it. */
const STILL = 0.45;

/** A still of a sign that plays while you point at it, focus it or tap it. For scanning many signs at once:
 *  a page of moving hands can't be read. */
export default function SignTile({ src, word, href, detail }: { src: string; word: string; href: string; detail?: string | null }) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  const play = () => {
    const v = video.current;
    if (!v || !v.paused) return;
    v.currentTime = 0;
    v.play().catch(() => {});
  };
  const rest = () => {
    const v = video.current;
    if (!v) return;
    v.pause();
    if (Number.isFinite(v.duration)) v.currentTime = v.duration * STILL;
  };

  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-label={`Play the sign for ${word}`}
        data-playing={playing}
        className="sign-frame block aspect-[4/3] w-full"
        onPointerEnter={(e) => e.pointerType === "mouse" && play()}
        onPointerLeave={(e) => e.pointerType === "mouse" && rest()}
        onBlur={rest}
        onClick={play}
      >
        <video
          ref={video}
          src={src}
          muted
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => settle(e.currentTarget, STILL)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={rest}
          className="pointer-events-none h-full w-full object-contain"
        />
      </button>
      <Link href={href} className="mt-1 block py-2 text-lg font-semibold leading-tight hover:underline">
        {word}
        {detail && <span className="block text-sm font-normal text-black/65">{detail}</span>}
      </Link>
    </li>
  );
}

export function PlayHint() {
  return (
    <p className="text-sm text-black/65">
      <span className="hidden [@media(hover:hover)]:inline">Point at a picture to see it signed.</span>
      <span className="[@media(hover:hover)]:hidden">Tap a picture to see it signed.</span>
    </p>
  );
}
