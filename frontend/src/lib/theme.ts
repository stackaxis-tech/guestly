/**
 * Light / dark appearance. A per-device choice (kept in localStorage, not on the account),
 * applied as <html class="dark">. index.html applies it before the first paint, so there is no flash.
 * Guest-facing documents (/i/ invoices, /p/ receipts) always stay light, and printing is always light.
 */
import { useSyncExternalStore } from "react";
import { isNative } from "./platform";

export type ThemeChoice = "light" | "dark" | "system";

const KEY = "guestly.theme";
const media = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
const listeners = new Set<() => void>();

export function themeChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function alwaysLight() {
  const p = window.location.pathname;
  return p.startsWith("/i/") || p.startsWith("/p/");
}

export function isDark(choice = themeChoice()) {
  if (alwaysLight()) return false;
  return choice === "dark" || (choice === "system" && !!media?.matches);
}

/** Puts the current choice on the page: the html class, the browser bar colour and the phone's status bar. */
export function applyTheme() {
  const dark = isDark();
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  const bar = getComputedStyle(root).getPropertyValue("--color-paper").trim() || (dark ? "#1b1d1b" : "#ffffff");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bar);
  if (isNative) void nativeBar(dark, bar);
  listeners.forEach((l) => l());
}

async function nativeBar(dark: boolean, color: string) {
  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
    const { Capacitor } = await import("@capacitor/core");
    if (Capacitor.getPlatform() === "android") await StatusBar.setBackgroundColor({ color });
  } catch {
    // Cosmetic only.
  }
}

export function setThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // Private mode: the choice lasts until the page is closed.
  }
  applyTheme();
}

/** Follows the device setting live while the choice is "system". */
export function watchTheme() {
  media?.addEventListener("change", () => {
    if (themeChoice() === "system") applyTheme();
  });
  applyTheme();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useThemeChoice(): [ThemeChoice, (c: ThemeChoice) => void] {
  const choice = useSyncExternalStore(subscribe, themeChoice);
  return [choice, setThemeChoice];
}
