import { createContext, useContext, useEffect, useState } from "react";
import type { Settings } from "../../../../packages/shared/src";

export type Theme = Settings["theme"];
const KEY = "asynxchat.theme";

/** The last chosen theme, so the sign-in screen and the first paint match it. */
export function storedTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    if (value === "light" || value === "dark" || value === "system") return value;
  } catch {
    // Storage is optional.
  }
  return "dark";
}

export function applyTheme(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
}

export function useAppliedTheme(theme: Theme) {
  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // Storage is optional.
    }
    if (theme !== "system") return;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const change = () => applyTheme("system");
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [theme]);
}

export const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void }>({ theme: "dark", setTheme: () => {} });
export const useTheme = () => useContext(ThemeContext);
export const useLocalTheme = () => useState<Theme>(storedTheme);
