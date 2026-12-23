import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { motion } from "motion/react";
import { ChevronDown, Loader2, type LucideIcon } from "lucide-react";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { spring } from "@/lib/motion";

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  const { t } = useI18n();
  return (
    <motion.span className={cn("inline-flex", className)} animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.9, ease: "linear" }} role="status" aria-label={t.common.loading}>
      <Loader2 size={size} strokeWidth={2} />
    </motion.span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <motion.div className={cn("rounded-md bg-active", className)} animate={{ opacity: [0.5, 1, 0.5] }} transition={{ repeat: Infinity, duration: 1.6, ease: "easeInOut" }} aria-hidden />;
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-[20px] w-[34px] shrink-0 items-center rounded-full border border-transparent px-[2px] transition-colors duration-200 disabled:opacity-50",
        checked ? "justify-end bg-accent" : "justify-start bg-border-strong",
      )}
    >
      <motion.span layout transition={spring} className="h-[14px] w-[14px] rounded-full bg-white shadow-sm" />
    </button>
  );
}

const fieldBase =
  "w-full rounded-md border border-border bg-surface px-3 text-[13px] text-fg placeholder:text-subtle transition-[border-color,box-shadow] duration-150 hover:border-border-strong focus:border-accent focus:shadow-[var(--ring)] focus:outline-none disabled:opacity-50";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { icon?: LucideIcon; right?: ReactNode }>(function Input(
  { className, icon: Icon, right, ...p },
  ref,
) {
  if (!Icon && !right) return <input ref={ref} className={cn(fieldBase, "h-9", className)} {...p} />;
  return (
    <div className="relative w-full">
      {Icon && <Icon size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-subtle" aria-hidden />}
      <input ref={ref} className={cn(fieldBase, "h-9", Icon && "pl-8", right && "pr-14", className)} {...p} />
      {right && <div className="absolute right-2 top-1/2 -translate-y-1/2">{right}</div>}
    </div>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(fieldBase, "min-h-[88px] resize-y py-2 leading-5", className)} {...p} />;
});

export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select className={cn(fieldBase, "h-9 cursor-pointer appearance-none pr-8", className)} {...p}>
        {children}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-subtle" aria-hidden />
    </div>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="block text-xs text-subtle">{hint}</span>}
    </label>
  );
}

interface SegOpt<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
}
export function Segmented<T extends string>({ value, onChange, options, size = "md", iconOnly, className }: { value: T; onChange: (v: T) => void; options: SegOpt<T>[]; size?: "sm" | "md"; iconOnly?: boolean; className?: string }) {
  const id = useId();
  return (
    <div role="tablist" className={cn("inline-flex items-center gap-0.5 rounded-lg bg-active p-0.5", className)}>
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            type="button"
            key={o.value}
            role="tab"
            aria-selected={active}
            aria-label={o.label}
            title={iconOnly ? o.label : undefined}
            onClick={() => onChange(o.value)}
            className={cn(
              "no-ring relative inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent",
              size === "sm" ? "h-6 px-2 text-xs" : "h-7 px-2.5 text-[13px]",
              active ? "text-fg" : "text-muted hover:text-fg",
            )}
          >
            {active && <motion.span layoutId={`seg-${id}`} transition={spring} className="absolute inset-0 rounded-md bg-surface shadow-sm ring-1 ring-border" />}
            {Icon && <Icon size={14} className="relative" aria-hidden />}
            {!iconOnly && <span className="relative">{o.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Underline tabs with a sliding indicator. */
export function Tabs<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; className?: string }) {
  const id = useId();
  return (
    <div role="tablist" className={cn("scroll-hide flex gap-1 overflow-x-auto border-b border-border", className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            type="button"
            key={o.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn("no-ring relative inline-flex h-9 shrink-0 items-center gap-1.5 px-2.5 text-[13px] font-medium transition-colors", active ? "text-fg" : "text-muted hover:text-fg")}
          >
            {o.label}
            {o.count !== undefined && <span className="rounded bg-active px-1 text-2xs text-muted">{o.count}</span>}
            {active && <motion.span layoutId={`tab-${id}`} transition={spring} className="absolute inset-x-1.5 -bottom-px h-0.5 rounded-full bg-accent" />}
          </button>
        );
      })}
    </div>
  );
}

const tones = {
  neutral: "bg-active text-muted",
  accent: "bg-accent-soft text-accent-text",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};
export function Badge({ tone = "neutral", children, icon: Icon, className }: { tone?: keyof typeof tones; children: ReactNode; icon?: LucideIcon; className?: string }) {
  return (
    <span className={cn("inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-2xs font-medium", tones[tone], className)}>
      {Icon && <Icon size={11} aria-hidden />}
      {children}
    </span>
  );
}

export function StatusDot({ status }: { status: "idle" | "running" | "error" | "paused" | "done" | "cancelled" }) {
  const c = { idle: "bg-subtle", running: "bg-accent", error: "bg-danger", paused: "bg-warning", done: "bg-success", cancelled: "bg-subtle" }[status];
  return (
    <span className="relative inline-flex h-2 w-2">
      {status === "running" && <motion.span className={cn("absolute inset-0 rounded-full", c)} animate={{ scale: [1, 2.4], opacity: [0.5, 0] }} transition={{ repeat: Infinity, duration: 1.5, ease: "easeOut" }} />}
      <span className={cn("relative h-2 w-2 rounded-full", c)} />
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border border-border bg-surface-2 px-1 font-mono text-[10px] font-medium text-muted">{children}</kbd>;
}

export function Progress({ value, className, tone = "accent" }: { value: number; className?: string; tone?: "accent" | "success" | "danger" }) {
  const c = { accent: "bg-accent", success: "bg-success", danger: "bg-danger" }[tone];
  return (
    <div className={cn("h-1 w-full overflow-hidden rounded-full bg-active", className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <motion.div className={cn("h-full rounded-full", c)} initial={false} animate={{ width: `${value}%` }} transition={{ duration: 0.3, ease: "easeOut" }} />
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action, className }: { icon: LucideIcon; title: string; description?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-16 text-center", className)}>
      <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-surface text-muted shadow-xs">
        <Icon size={18} strokeWidth={1.75} aria-hidden />
      </div>
      <h3 className="text-sm font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-[13px] text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
