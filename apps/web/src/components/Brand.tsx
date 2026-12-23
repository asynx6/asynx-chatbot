import { cn } from "@/utils/cn";

/** The app icon; which of the two shows follows the theme (the `dark` class on <html>). */
export function BrandIcon({ className }: { className?: string }) {
  return (
    <span className={cn("block shrink-0", className)} aria-hidden>
      <img src="/brand/icon-light.png" alt="" className="h-full w-full dark:hidden" />
      <img src="/brand/icon-dark.png" alt="" className="hidden h-full w-full dark:block" />
    </span>
  );
}

/** The "A" on its own, without a background. */
export function BrandMark({ className }: { className?: string }) {
  return <img src="/brand/mark.png" alt="" aria-hidden className={cn("shrink-0 select-none", className)} draggable={false} />;
}
