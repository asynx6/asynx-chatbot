import { useEffect, useState, useCallback } from "react";

/** Tiny hash router — keeps the single-file build working from any host. */
function read(): string {
  const h = window.location.hash.replace(/^#/, "");
  return h || "/";
}

export function navigate(to: string) {
  if (read() !== to) window.location.hash = to;
}

export function useRoute() {
  const [path, setPath] = useState(read());
  useEffect(() => {
    const on = () => setPath(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const [clean, qs] = path.split("?");
  const parts = clean.split("/").filter(Boolean);
  return { path: clean, parts, section: parts[0] ?? "chat", param: parts[1], query: new URLSearchParams(qs ?? "") };
}

export function useNavigate() {
  return useCallback((to: string) => navigate(to), []);
}
