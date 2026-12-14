/** Recordings made in a browser don't say how long they are until they've been read to the end. Finds the real
 *  length, then goes to `at` (0 to 1). */
export function settle(v: HTMLVideoElement, at = 0) {
  const go = () => void (v.currentTime = v.duration * at);
  if (Number.isFinite(v.duration)) return at ? go() : undefined;
  const found = () => {
    if (!Number.isFinite(v.duration)) return;
    v.removeEventListener("durationchange", found);
    delete v.dataset.measuring;
    go();
    if (v.autoplay) v.play().catch(() => {});
  };
  v.addEventListener("durationchange", found);
  v.dataset.measuring = "1"; // reaching the end this way isn't the sign finishing
  v.currentTime = 1e7;
}
