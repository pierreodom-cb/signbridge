/** A short vibration to go with something visible, never instead of it. Phones only: iPhones don't allow it on the web. */
export function buzz(kind: "done" | "go" | "problem") {
  if (typeof navigator === "undefined" || !navigator.vibrate) return;
  navigator.vibrate({ done: 60, go: 150, problem: [150, 80, 150] }[kind]);
}
