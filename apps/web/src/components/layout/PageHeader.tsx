import type { ReactNode } from "react";
import { Menu } from "lucide-react";
import { IconButton } from "@/components/ui/Button";
import { useI18n } from "@/i18n";
import { useShell } from "./shell";
import { ThemeToggle } from "./ThemeToggle";
import { cn } from "@/utils/cn";

export function PageHeader({ title, subtitle, actions, leading, theme = true }: { title: ReactNode; subtitle?: string; actions?: ReactNode; leading?: ReactNode; theme?: boolean }) {
  const { isMobile, openDrawer } = useShell();
  const { t } = useI18n();
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-bg px-3 sm:px-4">
      {isMobile && <IconButton icon={Menu} label={t.nav.menu} onClick={openDrawer} className="-ml-1" />}
      {leading}
      <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
        <h1 className="truncate text-[14px] font-semibold tracking-tight">{title}</h1>
        {subtitle && <span className="hidden truncate text-[13px] text-subtle sm:block">{subtitle}</span>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {actions}
        {theme && <ThemeToggle />}
      </div>
    </header>
  );
}

export function PageBody({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className={cn("mx-auto w-full px-4 py-6 sm:px-6 sm:py-8", wide ? "max-w-6xl" : "max-w-5xl", className)}>{children}</div>
    </div>
  );
}

export function SectionTitle({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {description && <p className="mt-0.5 max-w-xl text-[13px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
