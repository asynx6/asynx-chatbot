import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Sidebar } from "./Sidebar";
import { ShellContext } from "./shell";
import { useMediaQuery } from "@/lib/hooks";
import { navigate, useRoute } from "@/lib/router";
import { useSettings } from "@/lib/settings";
import { ease, pageVariants } from "@/lib/motion";
import { ChatPage } from "@/pages/ChatPage";
import { PageBoundary } from "./PageBoundary";

// The chat is the start page; the others load when first opened.
const ProjectsPage = lazy(() => import("@/pages/ProjectsPage").then((m) => ({ default: m.ProjectsPage })));
const SkillsPage = lazy(() => import("@/pages/SkillsPage").then((m) => ({ default: m.SkillsPage })));
const AgentsPage = lazy(() => import("@/pages/AgentsPage").then((m) => ({ default: m.AgentsPage })));
const ActivityPage = lazy(() => import("@/pages/ActivityPage").then((m) => ({ default: m.ActivityPage })));
const TerminalPage = lazy(() => import("@/pages/TerminalPage").then((m) => ({ default: m.TerminalPage })));
const FilesPage = lazy(() => import("@/pages/FilesPage").then((m) => ({ default: m.FilesPage })));
const ResearchPage = lazy(() => import("@/pages/ResearchPage").then((m) => ({ default: m.ResearchPage })));
const SettingsPage = lazy(() => import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));

export function AppShell() {
  const isMobile = useMediaQuery("(max-width: 767px)");
  const { settings, update } = useSettings();
  const [drawer, setDrawer] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const route = useRoute();
  const collapsed = settings.sidebarCollapsed;

  useEffect(() => {
    if (!isMobile) setDrawer(false);
  }, [isMobile]);

  const toggleSidebar = useCallback(() => update({ sidebarCollapsed: !collapsed }), [update, collapsed]);
  const openDrawer = useCallback(() => setDrawer(true), []);
  const focusSearch = useCallback(() => {
    if (isMobile) setDrawer(true);
    else if (collapsed) update({ sidebarCollapsed: false });
    setTimeout(() => searchRef.current?.focus(), 260);
  }, [isMobile, collapsed, update]);
  const newChat = useCallback(() => {
    navigate("/");
    window.dispatchEvent(new Event("asynx:focus-composer"));
  }, []);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "k") {
        e.preventDefault();
        focusSearch();
      } else if (k === "o" && e.shiftKey) {
        e.preventDefault();
        newChat();
      } else if (k === "b") {
        e.preventDefault();
        isMobile ? setDrawer((d) => !d) : toggleSidebar();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [focusSearch, newChat, toggleSidebar, isMobile]);

  useEffect(() => {
    if (!drawer) return;
    const on = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [drawer]);

  const ctx = useMemo(() => ({ isMobile, collapsed, toggleSidebar, openDrawer, focusSearch, newChat }), [isMobile, collapsed, toggleSidebar, openDrawer, focusSearch, newChat]);

  const page = (() => {
    switch (route.section) {
      case "projects":
        return <ProjectsPage />;
      case "skills":
        return <SkillsPage />;
      case "agents":
        return <AgentsPage />;
      case "activity":
        return <ActivityPage />;
      case "terminal":
        return <TerminalPage />;
      case "files":
        return <FilesPage />;
      case "research":
        return <ResearchPage />;
      case "settings":
        return <SettingsPage />;
      default:
        return <ChatPage />;
    }
  })();

  return (
    <ShellContext.Provider value={ctx}>
      <div className="flex h-full bg-bg">
        {!isMobile && (
          <motion.aside
            initial={false}
            animate={{ width: collapsed ? 56 : 272 }}
            transition={{ duration: 0.24, ease: ease.out }}
            className="relative z-20 h-full shrink-0 overflow-hidden border-r border-border bg-sidebar"
            aria-label="Sidebar"
          >
            <Sidebar collapsed={collapsed} onToggle={toggleSidebar} searchRef={searchRef} />
          </motion.aside>
        )}

        <AnimatePresence>
          {isMobile && drawer && (
            <div className="fixed inset-0 z-50">
              <motion.div className="absolute inset-0 bg-[var(--overlay)]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={() => setDrawer(false)} />
              <motion.aside
                className="absolute inset-y-0 left-0 w-[min(86vw,320px)] border-r border-border bg-sidebar shadow-lg"
                initial={{ x: "-100%" }}
                animate={{ x: 0 }}
                exit={{ x: "-100%" }}
                transition={{ duration: 0.26, ease: ease.out }}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={{ left: 0.4, right: 0 }}
                onDragEnd={(_, i) => i.offset.x < -70 && setDrawer(false)}
                aria-label="Navigation drawer"
              >
                <Sidebar collapsed={false} mobile onNavigate={() => setDrawer(false)} onToggle={() => setDrawer(false)} searchRef={searchRef} />
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        <main className="flex min-w-0 flex-1 flex-col">
          {/* Enter animation only: waiting for the old page to leave could stall and leave the screen blank. */}
          <motion.div key={route.section} variants={pageVariants} initial="hidden" animate="show" className="flex min-h-0 flex-1 flex-col">
            <PageBoundary>
              <Suspense fallback={null}>{page}</Suspense>
            </PageBoundary>
          </motion.div>
        </main>
      </div>
    </ShellContext.Provider>
  );
}
