import { useState, type FormEvent } from "react";
import { LanguageSelect, useI18n } from "../i18n";
import { api } from "../lib/api";

export function Auth({ onSignedIn }: { onSignedIn: () => void }) {
  const { t, error, language } = useI18n();
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFailure(null);
    try {
      await api(register ? "/api/auth/register" : "/api/auth/login", "POST", { email, password });
      if (register) await api("/api/settings", "PATCH", { language });
      onSignedIn();
    } catch (e) {
      setFailure(e);
      setBusy(false);
    }
  };

  return (
    <main className="auth">
      <form className="card form" onSubmit={(e) => void submit(e)}>
        <h1>AsynxChat</h1>
        <p className="muted">{t.tagline}</p>
        <label>{t.auth.email}<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>{t.auth.password}
          <input type="password" required minLength={register ? 10 : 1} autoComplete={register ? "new-password" : "current-password"}
            value={password} onChange={(e) => setPassword(e.target.value)} />
          {register && <small className="muted">{t.auth.passwordHint}</small>}
        </label>
        {failure !== null && <p className="error" role="alert">{error(failure)}</p>}
        <button type="submit" disabled={busy}>{register ? t.auth.signUp : t.auth.signIn}</button>
        <button type="button" className="ghost" onClick={() => { setRegister(!register); setFailure(null); }}>
          {register ? t.auth.toSignIn : t.auth.toSignUp}
        </button>
        <LanguageSelect />
      </form>
    </main>
  );
}
