import { Check, Cpu, LogOut, Monitor, Moon, Sun, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import type { Settings as SettingsData, User } from "../../../../packages/shared/src";
import { LanguageSelect, useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { useTheme } from "@/lib/theme";
import { cn } from "@/utils/cn";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Input, Kbd, Textarea } from "@/components/ui/Controls";

interface Props {
  user: User;
  settings: SettingsData;
  webSearch: boolean;
  onChange: (change: Partial<SettingsData>) => Promise<void>;
  onSignedOut: () => void;
}

const Group = ({ title, description, children }: { title: string; description?: string; children: ReactNode }) => (
  <section className="mb-8">
    <h2 className="text-[13px] font-semibold">{title}</h2>
    {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
    <div className="mt-3 space-y-4 rounded-xl border border-border bg-surface p-4">{children}</div>
  </section>
);

export function Settings({ user, settings, webSearch, onChange, onSignedOut }: Props) {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const [instructions, setInstructions] = useState(settings.instructions);
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<{ failure?: unknown } | null>(null);
  const attempt = async (action: () => Promise<unknown>) => {
    setStatus(null);
    try {
      await action();
      setStatus({}); // translated at render time, so it follows a language change
    } catch (e) {
      setStatus({ failure: e });
    }
  };
  const leave = (url: string, method: string, body?: unknown) => attempt(async () => { await api(url, method, body); onSignedOut(); });
  const themes = [["light", t.settings.light, Sun], ["dark", t.settings.dark, Moon], ["system", t.settings.system, Monitor]] as const;

  return (
    <>
      <PageHeader title={t.settings.title} />
      <PageBody className="max-w-2xl">
        {status && <p role="status" className={cn("mb-4 text-[13px]", status.failure ? "text-danger" : "text-success")}>{status.failure ? error(status.failure) : t.common.saved}</p>}

        <Group title={t.settings.appearance}>
          <div role="group" aria-label={t.settings.theme} className="grid grid-cols-3 gap-2">
            {themes.map(([value, label, Icon]) => (
              <button key={value} type="button" aria-pressed={theme === value} onClick={() => setTheme(value)}
                className={cn("flex items-center gap-2 rounded-lg border px-3 py-2.5 text-[13px] font-medium", theme === value ? "border-accent bg-accent-soft" : "border-border hover:border-border-strong")}>
                <Icon size={15} aria-hidden /><span className="truncate">{label}</span>{theme === value && <Check size={14} className="ml-auto shrink-0 text-accent max-sm:hidden" aria-hidden />}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-4 text-[13px]">
            <span className="font-medium">{t.common.language}</span>
            <div className="w-52"><LanguageSelect onChange={(language) => void attempt(() => onChange({ language }))} /></div>
          </div>
        </Group>

        <Group title={t.providers.title}>
          <Button icon={Cpu} onClick={() => void navigate("/providers")}>{t.settings.manageProviders}</Button>
          <p className="text-[13px] text-muted">{t.settings.webSearch}: {webSearch ? t.settings.configured : t.settings.notConfigured}</p>
        </Group>

        <Group title={t.settings.instructions} description={t.settings.instructionsHint}>
          <Textarea aria-label={t.settings.instructions} className="min-h-[140px]" maxLength={8000} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
          <Button variant="primary" onClick={() => void attempt(() => onChange({ instructions }))}>{t.common.save}</Button>
        </Group>

        <Group title={t.settings.shortcuts}>
          <ul className="space-y-2 text-[13px]">
            {([["Ctrl K", t.nav.search], ["Ctrl Shift O", t.nav.newChat], ["Ctrl B", t.nav.menu], ["Enter", t.chat.send], ["Shift Enter", t.settings.newLine]] as const).map(([keys, label]) => (
              <li key={keys} className="flex items-center justify-between gap-3"><span className="text-muted">{label}</span><span className="flex gap-1">{keys.split(" ").map((k) => <Kbd key={k}>{k}</Kbd>)}</span></li>
            ))}
          </ul>
        </Group>

        <Group title={t.settings.account} description={user.email}>
          <div className="flex flex-wrap gap-2">
            <Button icon={LogOut} onClick={() => void leave("/api/auth/logout", "POST")}>{t.settings.signOut}</Button>
            <Button onClick={() => void leave("/api/auth/logout-all", "POST")}>{t.settings.signOutAll}</Button>
          </div>
          <p className="text-[13px] text-muted">{t.settings.deleteWarning}</p>
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void leave("/api/account", "DELETE", { password }); }}>
            <div className="min-w-[180px] flex-1">
              <Input type="password" required aria-label={t.auth.password} placeholder={t.auth.password} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <Button type="submit" variant="danger" size="lg" icon={Trash2}>{t.settings.deleteAccount}</Button>
          </form>
        </Group>
      </PageBody>
    </>
  );
}
