"use client";

import { useSyncExternalStore } from "react";

// Signs kept for later, by meaning. On this device only: nobody else sees the list.
const KEY = "signbridge:saved";
const EMPTY: string[] = [];
const listeners = new Set<() => void>();
let cache: { raw: string | null; list: string[] } = { raw: null, list: EMPTY };

function read(): string[] {
  const raw = localStorage.getItem(KEY);
  if (raw !== cache.raw) {
    let list = EMPTY;
    try {
      const parsed: unknown = JSON.parse(raw ?? "[]");
      if (Array.isArray(parsed)) list = parsed.filter((s): s is string => typeof s === "string");
    } catch { /* unreadable: start again */ }
    cache = { raw, list };
  }
  return cache.list;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
}

export function useSaved() {
  const saved = useSyncExternalStore(subscribe, read, () => EMPTY);
  const toggle = (slug: string) => {
    const now = read();
    localStorage.setItem(KEY, JSON.stringify(now.includes(slug) ? now.filter((s) => s !== slug) : [slug, ...now]));
    listeners.forEach((fn) => fn());
  };
  return { saved, toggle };
}
