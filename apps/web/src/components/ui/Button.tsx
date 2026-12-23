import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { motion, type HTMLMotionProps } from "motion/react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/utils/cn";
import { Spinner } from "./Controls";
import { Tooltip } from "./Tooltip";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "subtle";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "bg-accent text-accent-fg hover:bg-accent-hover shadow-xs",
  secondary: "bg-surface text-fg border border-border hover:bg-surface-2 hover:border-border-strong shadow-xs",
  subtle: "bg-active text-fg hover:bg-hover",
  ghost: "text-muted hover:text-fg hover:bg-hover active:bg-active",
  danger: "bg-danger-soft text-danger hover:bg-danger hover:text-white",
};
const sizes: Record<Size, string> = {
  sm: "h-7 px-2.5 text-[13px] gap-1.5 rounded-md",
  md: "h-8 px-3 text-[13px] gap-2 rounded-md",
  lg: "h-10 px-4 text-sm gap-2 rounded-lg",
};

interface BtnProps extends Omit<HTMLMotionProps<"button">, "children"> {
  variant?: Variant;
  size?: Size;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
  loading?: boolean;
  children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = "secondary", size = "md", icon: Icon, iconRight: IconR, loading, disabled, className, children, type = "button", ...rest },
  ref,
) {
  return (
    <motion.button
      ref={ref}
      type={type}
      whileTap={disabled || loading ? undefined : { scale: 0.97 }}
      transition={{ duration: 0.1 }}
      disabled={disabled || loading}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center font-medium whitespace-nowrap transition-colors duration-150 disabled:opacity-50 disabled:pointer-events-none",
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={14} /> : Icon && <Icon size={15} strokeWidth={1.75} aria-hidden />}
      {children}
      {IconR && <IconR size={15} strokeWidth={1.75} aria-hidden />}
    </motion.button>
  );
});

interface IconBtnProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart"> {
  icon: LucideIcon;
  label: string;
  shortcut?: string;
  size?: "sm" | "md" | "lg";
  variant?: "ghost" | "subtle" | "secondary" | "primary" | "danger";
  active?: boolean;
  tooltip?: boolean;
  side?: "top" | "bottom" | "right" | "left";
  iconSize?: number;
}

export const IconButton = forwardRef<HTMLButtonElement, IconBtnProps>(function IconButton(
  { icon: Icon, label, shortcut, size = "md", variant = "ghost", active, tooltip = true, side = "bottom", iconSize, className, type = "button", ...rest },
  ref,
) {
  const dims = { sm: "h-7 w-7", md: "h-8 w-8", lg: "h-10 w-10" }[size];
  const btn = (
    <motion.button
      ref={ref}
      type={type}
      aria-label={label}
      whileTap={rest.disabled ? undefined : { scale: 0.92 }}
      transition={{ duration: 0.1 }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md transition-colors duration-150 disabled:opacity-40 disabled:pointer-events-none",
        dims,
        variants[variant],
        active && "bg-active text-fg",
        className,
      )}
      {...(rest as HTMLMotionProps<"button">)}
    >
      <Icon size={iconSize ?? (size === "sm" ? 15 : 17)} strokeWidth={1.75} aria-hidden />
    </motion.button>
  );
  if (!tooltip) return btn;
  return (
    <Tooltip label={label} shortcut={shortcut} side={side}>
      {btn}
    </Tooltip>
  );
});
