import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { useI18n } from "@/i18n";
import { useMediaQuery } from "@/lib/hooks";
import { ease, pageVariants } from "@/lib/motion";
import { ShellContext } from "./shell";
import { Sidebar } from "./Sidebar";

const COLLAPSED = "asynxchat.sidebar";

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED) === "1");
  const [drawer, setDrawer] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => setDrawer(false), [pathname, isMobile]);
  const toggle = useCallback(() => setCollapsed((c) => {
    localStorage.setItem(COLLAPSED, c ? "0" : "1");
    return !c;
  }), []);

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setDrawer(false);
      // The terminal needs its control keys.
      if (!(e.ctrlKey || e.metaKey) || (e.target as Element).closest?.(".xterm")) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        if (isMobile) setDrawer(true);
        else if (collapsed) toggle();
        setTimeout(() => searchRef.current?.focus(), 260);
      } else if (key === "o" && e.shiftKey) {
        e.preventDefault();
        void navigate("/");
      } else if (key === "b") {
        e.preventDefault();
        if (isMobile) setDrawer((d) => !d);
        else toggle();
      }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [isMobile, collapsed, toggle, navigate]);

  const context = useMemo(() => ({ isMobile, openDrawer: () => setDrawer(true) }), [isMobile]);
  // Conversations share one page instance; other sections animate in.
  const section = pathname.startsWith("/c/") ? "" : pathname.split("/")[1];

  return (
    <ShellContext.Provider value={context}>
      <div className="flex h-full bg-bg">
        {!isMobile && (
          <motion.aside initial={false} animate={{ width: collapsed ? 56 : 272 }} transition={{ duration: 0.24, ease: ease.out }}
            className="relative z-20 h-full shrink-0 overflow-hidden border-r border-border bg-sidebar">
            <Sidebar collapsed={collapsed} onToggle={toggle} searchRef={searchRef} />
          </motion.aside>
        )}
        <AnimatePresence>
          {isMobile && drawer && (
            <div className="fixed inset-0 z-50">
              <motion.div className="absolute inset-0 bg-[var(--overlay)]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrawer(false)} />
              <motion.aside aria-label={t.nav.menu} className="absolute inset-y-0 left-0 w-[min(86vw,320px)] border-r border-border bg-sidebar shadow-lg"
                initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ duration: 0.26, ease: ease.out }}>
                <Sidebar collapsed={false} mobile onNavigate={() => setDrawer(false)} onToggle={() => setDrawer(false)} searchRef={searchRef} />
              </motion.aside>
            </div>
          )}
        </AnimatePresence>
        <main className="flex min-w-0 flex-1 flex-col">
          <motion.div key={section} variants={pageVariants} initial="hidden" animate="show" className="flex min-h-0 flex-1 flex-col">
            {children}
          </motion.div>
        </main>
      </div>
    </ShellContext.Provider>
  );
}
