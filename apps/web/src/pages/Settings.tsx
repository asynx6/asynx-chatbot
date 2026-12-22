import { useState } from "react";
import type { Settings as SettingsData, User } from "../../../../packages/shared/src";
import { LanguageSelect, useI18n } from "../i18n";
import { api } from "../lib/api";

interface Props {
  user: User;
  settings: SettingsData;
  webSearch: boolean;
  onChange: (change: Partial<SettingsData>) => Promise<void>;
  onSignedOut: () => void;
}

export function Settings({ user, settings, webSearch, onChange, onSignedOut }: Props) {
  const { t, error } = useI18n();
  const [instructions, setInstructions] = useState(settings.instructions);
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const attempt = async (action: () => Promise<unknown>) => {
    setStatus(null);
    try {
      await action();
      setStatus({ ok: true, text: t.common.saved });
    } catch (e) {
      setStatus({ ok: false, text: error(e) });
    }
  };
  const leave = (url: string, method: string, body?: unknown) => attempt(async () => { await api(url, method, body); onSignedOut(); });

  return (
    <div className="page">
      <h1>{t.settings.title}</h1>
      {status && <p className={status.ok ? "success" : "error"} role="status">{status.text}</p>}
      <section className="card form">
        <h2>{t.settings.appearance}</h2>
        <label>{t.common.language}<LanguageSelect onChange={(language) => void attempt(() => onChange({ language }))} /></label>
        <label>{t.settings.theme}
          <select value={settings.theme} onChange={(e) => void attempt(() => onChange({ theme: e.target.value as "dark" | "light" }))}>
            <option value="dark">{t.settings.dark}</option>
            <option value="light">{t.settings.light}</option>
          </select>
        </label>
      </section>
      <form className="card form" onSubmit={(e) => { e.preventDefault(); void attempt(() => onChange({ instructions })); }}>
        <h2>{t.settings.instructions}</h2>
        <p className="muted">{t.settings.instructionsHint}</p>
        <textarea aria-label={t.settings.instructions} rows={6} maxLength={8000} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
        <div className="row"><button type="submit">{t.common.save}</button></div>
      </form>
      <section className="card">
        <h2>{t.settings.webSearch}</h2>
        <p className="muted">{webSearch ? t.settings.configured : t.settings.notConfigured}</p>
      </section>
      <section className="card form">
        <h2>{t.settings.account}</h2>
        <p className="muted">{user.email}</p>
        <div className="row">
          <button type="button" className="ghost" onClick={() => void leave("/api/auth/logout", "POST")}>{t.settings.signOut}</button>
          <button type="button" className="ghost" onClick={() => void leave("/api/auth/logout-all", "POST")}>{t.settings.signOutAll}</button>
        </div>
        <p className="muted">{t.settings.deleteWarning}</p>
        <form className="row" onSubmit={(e) => { e.preventDefault(); void leave("/api/account", "DELETE", { password }); }}>
          <input type="password" required aria-label={t.auth.password} placeholder={t.auth.password} autoComplete="current-password"
            value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="submit" className="danger">{t.settings.deleteAccount}</button>
        </form>
      </section>
    </div>
  );
}
