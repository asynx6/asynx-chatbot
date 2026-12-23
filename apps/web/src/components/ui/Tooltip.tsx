import { useRef, useState, useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/utils/cn";

interface Props {
  label: string;
  shortcut?: string;
  side?: "top" | "bottom" | "right" | "left";
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}

export function Tooltip({ label, shortcut, side = "bottom", children, className, disabled }: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const show = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      if (side === "bottom") setPos({ x: r.left + r.width / 2, y: r.bottom + 8 });
      else if (side === "top") setPos({ x: r.left + r.width / 2, y: r.top - 8 });
      else if (side === "right") setPos({ x: r.right + 10, y: r.top + r.height / 2 });
      else setPos({ x: r.left - 10, y: r.top + r.height / 2 });
    }, 320);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setPos(null);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const transform = {
    bottom: "-translate-x-1/2",
    top: "-translate-x-1/2 -translate-y-full",
    right: "-translate-y-1/2",
    left: "-translate-x-full -translate-y-1/2",
  }[side];

  return (
    <span
      ref={ref}
      className={cn("inline-flex", className)}
      onPointerEnter={(e) => e.pointerType === "mouse" && !disabled && show()}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={() => !disabled && show()}
      onBlur={hide}
    >
      {children}
      {createPortal(
        <AnimatePresence>
          {pos && (
            <div className={cn("pointer-events-none fixed z-[100]", transform)} style={{ left: pos.x, top: pos.y }} role="tooltip">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1, transition: { duration: 0.12 } }}
                exit={{ opacity: 0, transition: { duration: 0.08 } }}
                className="flex items-center gap-2 whitespace-nowrap rounded-md bg-fg px-2 py-1 text-xs font-medium text-bg shadow-md"
              >
                {label}
                {shortcut && <span className="rounded bg-bg/20 px-1 font-mono text-[10px] opacity-80">{shortcut}</span>}
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </span>
  );
}
