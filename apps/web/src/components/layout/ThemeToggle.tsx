import { Monitor, Moon, Sun } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { DropdownMenu } from "@/components/ui/Menu";
import { IconButton } from "@/components/ui/Button";
import { useSettings } from "@/lib/settings";
import type { ThemePref } from "@/lib/types";

export function ThemeToggle({ side = "bottom", align = "end" }: { side?: "bottom" | "top" | "right"; align?: "start" | "end" }) {
  const { settings, setTheme, resolvedTheme } = useSettings();
  const item = (v: ThemePref, label: string, icon: typeof Sun) => ({ label, icon, checked: settings.theme === v, onSelect: () => setTheme(v) });
  const Icon = resolvedTheme === "dark" ? Moon : Sun;
  return (
    <DropdownMenu side={side} align={align} width={176} items={[item("light", "Light", Sun), item("dark", "Dark", Moon), item("system", "System", Monitor)]}>
      <IconButton
        icon={Icon}
        label="Theme"
        side={side === "right" ? "right" : side === "top" ? "top" : "bottom"}
        aria-haspopup="menu"
        className="relative overflow-hidden"
      />
    </DropdownMenu>
  );
}

/** Animated icon used in the appearance settings. */
export function ThemeGlyph({ theme }: { theme: "light" | "dark" }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span key={theme} initial={{ rotate: -40, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 40, opacity: 0 }} transition={{ duration: 0.15 }} className="inline-flex">
        {theme === "dark" ? <Moon size={16} /> : <Sun size={16} />}
      </motion.span>
    </AnimatePresence>
  );
}
