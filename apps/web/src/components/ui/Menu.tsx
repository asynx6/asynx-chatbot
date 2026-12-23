import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Check, type LucideIcon } from "lucide-react";
import { cn } from "@/utils/cn";
import { popover } from "@/lib/motion";

export type MenuItem =
  | { type: "separator" }
  | { type: "label"; label: string }
  | {
      type?: "item";
      label: string;
      icon?: LucideIcon;
      description?: string;
      shortcut?: string;
      danger?: boolean;
      checked?: boolean;
      disabled?: boolean;
      onSelect?: () => void;
    };

export interface Anchor {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface PopProps {
  anchor: Anchor;
  items: MenuItem[];
  onClose: () => void;
  align?: "start" | "end";
  side?: "bottom" | "top" | "right";
  width?: number;
}

function MenuPopover({ anchor, items, onClose, align = "start", side = "bottom", width = 224 }: PopProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; origin: string } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width: w, height: h } = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = align === "end" ? anchor.right - w : anchor.left;
    let top: number;
    let vOrigin = "top";
    if (side === "right") {
      left = anchor.right + 6;
      top = anchor.top;
    } else if (side === "top") {
      top = anchor.top - h - 6;
      vOrigin = "bottom";
      if (top < 8) {
        top = anchor.bottom + 6;
        vOrigin = "top";
      }
    } else {
      top = anchor.bottom + 6;
      if (top + h > vh - 8) {
        top = anchor.top - h - 6;
        vOrigin = "bottom";
      }
    }
    left = Math.max(8, Math.min(left, vw - w - 8));
    top = Math.max(8, Math.min(top, vh - h - 8));
    setPos({ left, top, origin: `${align === "end" ? "right" : "left"} ${vOrigin}` });
  }, [anchor, align, side]);

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const resize = () => onClose();
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", resize);
    };
  }, [onClose]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const els = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)") ?? []);
    if (!els.length) return;
    const i = els.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (i + 1) % els.length : (i - 1 + els.length) % els.length;
    els[next]!.focus();
  };

  return createPortal(
    <div className="fixed z-[90]" style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}>
      <motion.div
        ref={ref}
        tabIndex={-1}
        role="menu"
        onKeyDown={onKey}
        variants={popover}
        initial="hidden"
        animate="show"
        exit="exit"
        style={{ width, transformOrigin: pos?.origin ?? "top left", maxHeight: "min(420px, 70dvh)" }}
        className="no-ring overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-lg outline-none"
      >
        {items.map((it, i) => {
          if (it.type === "separator") return <div key={i} className="-mx-1 my-1 h-px bg-border" role="separator" />;
          if (it.type === "label")
            return (
              <div key={i} className="px-2 pb-1 pt-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">
                {it.label}
              </div>
            );
          const Icon = it.icon;
          return (
            <button
              key={i}
              role="menuitem"
              disabled={it.disabled}
              onClick={() => {
                onClose();
                it.onSelect?.();
              }}
              className={cn(
                "no-ring flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors disabled:opacity-40",
                it.danger ? "text-danger hover:bg-danger-soft focus:bg-danger-soft" : "text-fg hover:bg-hover focus:bg-hover",
              )}
            >
              {Icon && <Icon size={15} strokeWidth={1.75} className={cn("shrink-0", it.danger ? "" : "text-muted")} aria-hidden />}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{it.label}</span>
                {it.description && <span className="block truncate text-xs font-normal text-subtle">{it.description}</span>}
              </span>
              {it.shortcut && <span className="font-mono text-2xs text-subtle">{it.shortcut}</span>}
              {it.checked && <Check size={14} className="shrink-0 text-accent" aria-hidden />}
            </button>
          );
        })}
      </motion.div>
    </div>,
    document.body,
  );
}

interface DropdownProps {
  items: MenuItem[];
  children: ReactNode;
  align?: "start" | "end";
  side?: "bottom" | "top" | "right";
  width?: number;
}

/** Wraps a trigger element. Click toggles an animated menu. */
export function DropdownMenu({ items, children, align = "start", side = "bottom", width }: DropdownProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const toggle = () => {
    if (anchor) return setAnchor(null);
    const el = ref.current?.firstElementChild as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    if (r) setAnchor({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  };
  return (
    <>
      <span ref={ref} className="contents" onClick={toggle}>
        {children}
      </span>
      <AnimatePresence>{anchor && <MenuPopover key="m" anchor={anchor} items={items} onClose={close} align={align} side={side} width={width} />}</AnimatePresence>
    </>
  );
}

interface CtxProps {
  point: { x: number; y: number } | null;
  items: MenuItem[];
  onClose: () => void;
}
export function ContextMenu({ point, items, onClose }: CtxProps) {
  return (
    <AnimatePresence>
      {point && <MenuPopover key="c" anchor={{ left: point.x, right: point.x, top: point.y, bottom: point.y }} items={items} onClose={onClose} />}
    </AnimatePresence>
  );
}
