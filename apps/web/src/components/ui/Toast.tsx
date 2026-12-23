import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { springSoft } from "@/lib/motion";

type Kind = "success" | "error" | "info";
interface ToastItem {
  id: number;
  title: string;
  description?: string;
  kind: Kind;
}
interface Ctx {
  toast: (t: { title: string; description?: string; kind?: Kind }) => void;
}
const ToastCtx = createContext<Ctx>({ toast: () => {} });
export const useToast = () => useContext(ToastCtx);

let uid = 0;
const icons = { success: CheckCircle2, error: AlertCircle, info: Info };
const tone = { success: "text-success", error: "text-danger", info: "text-accent-text" };

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t: dict } = useI18n();
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const toast = useCallback(
    ({ title, description, kind = "success" }: { title: string; description?: string; kind?: Kind }) => {
      const id = ++uid;
      setItems((l) => [...l.slice(-3), { id, title, description, kind }]);
      window.setTimeout(() => dismiss(id), 3800);
    },
    [dismiss],
  );
  const value = useMemo(() => ({ toast }), [toast]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-3 top-14 z-[120] flex flex-col items-center gap-2 sm:inset-x-auto sm:top-auto sm:bottom-5 sm:right-5 sm:items-end" aria-live="polite">
        <AnimatePresence initial={false}>
          {items.map((t) => {
            const Icon = icons[t.kind];
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 16, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.14 } }}
                transition={springSoft}
                className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border border-border bg-surface px-3.5 py-3 shadow-lg sm:w-80"
              >
                <Icon size={17} className={cn("mt-0.5 shrink-0", tone[t.kind])} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium">{t.title}</p>
                  {t.description && <p className="mt-0.5 text-xs text-muted">{t.description}</p>}
                </div>
                <button onClick={() => dismiss(t.id)} aria-label={dict.common.dismiss} className="-mr-1 rounded p-0.5 text-subtle hover:text-fg">
                  <X size={14} />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}
