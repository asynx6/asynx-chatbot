import { useEffect, useState, useCallback } from "react";

/**
 * Small History API router. Pages use short internal paths ("/chat/<id>", "/settings/models");
 * the address bar shows the public ones ("/conversation/<id>", "/settings/provider").
 */
const PUBLIC: [internal: RegExp, shown: string][] = [
  [/^\/chat\/(?=.)/, "/conversation/"],
  [/^\/chat(?=$|\?)/, "/"],
  [/^\/settings\/models(?=$|\?)/, "/settings/provider"],
];

export const toPublic = (path: string) => {
  const rule = PUBLIC.find(([internal]) => internal.test(path));
  return rule ? path.replace(rule[0], rule[1]) : path;
};

export const fromPublic = (path: string) => path
  .replace(/^\/conversation(?=\/|$|\?)/, "/chat")
  .replace(/^\/skill(?=\/|$|\?)/, "/skills")
  .replace(/^\/setting(?=\/|$|\?)/, "/settings")
  .replace(/^\/settings\/providers?(?=$|\?)/, "/settings/models");

/** The current page as an internal path. */
export const currentPath = () => fromPublic(window.location.pathname + window.location.search);

const CHANGE = "asynx:route";

export function navigate(to: string, replace = false) {
  if (currentPath() === to) return;
  window.history[replace ? "replaceState" : "pushState"](null, "", toPublic(to));
  window.dispatchEvent(new Event(CHANGE));
}

// Addresses from older versions ("/#/files") and aliases are rewritten to the current form.
const old = window.location.hash.startsWith("#/") ? window.location.hash.slice(1) : undefined;
const wanted = toPublic(old ? fromPublic(old) : currentPath());
if (wanted !== window.location.pathname + window.location.search) window.history.replaceState(null, "", wanted);

// Ordinary links change the page without reloading, so running chats are not interrupted.
document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = (event.target as Element).closest?.("a[href]");
  const href = link?.getAttribute("href");
  if (!link || !href?.startsWith("/") || href.startsWith("//") || href.startsWith("/api/") || link.hasAttribute("download") || link.getAttribute("target") === "_blank") return;
  event.preventDefault();
  navigate(fromPublic(href));
});

export function useRoute() {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const on = () => setPath(currentPath());
    window.addEventListener("popstate", on);
    window.addEventListener(CHANGE, on);
    on();
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener(CHANGE, on);
    };
  }, []);
  const [clean, qs] = path.split("?");
  const parts = clean.split("/").filter(Boolean);
  return { path: clean, parts, section: parts[0] ?? "chat", param: parts[1], query: new URLSearchParams(qs ?? "") };
}

export function useNavigate() {
  return useCallback((to: string) => navigate(to), []);
}
