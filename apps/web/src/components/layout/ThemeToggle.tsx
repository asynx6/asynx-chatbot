import { Monitor, Moon, Sun } from "lucide-react";
import { useI18n } from "@/i18n";
import { useTheme, type Theme } from "@/lib/theme";
import { DropdownMenu } from "@/components/ui/Menu";
import { IconButton } from "@/components/ui/Button";

export function ThemeToggle({ side = "bottom" }: { side?: "bottom" | "top" }) {
  const { t } = useI18n();
  const { theme, setTheme } = useTheme();
  const item = (value: Theme, label: string, icon: typeof Sun) => ({ label, icon, checked: theme === value, onSelect: () => setTheme(value) });
  return (
    <DropdownMenu side={side} align="end" width={176}
      items={[item("light", t.settings.light, Sun), item("dark", t.settings.dark, Moon), item("system", t.settings.system, Monitor)]}>
      <IconButton icon={theme === "light" ? Sun : theme === "dark" ? Moon : Monitor} label={t.settings.theme} side={side} aria-haspopup="menu" />
    </DropdownMenu>
  );
}
