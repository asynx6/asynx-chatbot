import { Sparkles } from "lucide-react";
import { motion } from "motion/react";
import { useState, type FormEvent } from "react";
import { LanguageSelect, useI18n } from "@/i18n";
import { api, ApiError } from "@/lib/api";
import { fadeUp } from "@/lib/motion";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Controls";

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
      // Embedded or privacy-restricted browsers may silently drop the session cookie.
      await api("/api/me").catch((e: ApiError) => {
        throw e.status === 401 ? new ApiError("cookie_blocked") : e;
      });
      if (register) await api("/api/settings", "PATCH", { language });
      onSignedIn();
    } catch (e) {
      setFailure(e);
      // The account exists now, so the next attempt is a sign-in.
      if (e instanceof ApiError && e.code === "cookie_blocked") setRegister(false);
      setBusy(false);
    }
  };

  return (
    <main className="flex h-full flex-col overflow-y-auto bg-bg p-4">
      <div className="flex justify-end"><ThemeToggle /></div>
      <motion.div variants={fadeUp} initial="hidden" animate="show" className="m-auto w-full max-w-sm py-6">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-accent-fg"><Sparkles size={20} aria-hidden /></span>
          <h1 className="text-xl font-semibold tracking-tight">AsynxChat</h1>
          <p className="mt-1 text-[13px] text-muted">{t.tagline}</p>
        </div>
        <form className="space-y-4 rounded-xl border border-border bg-surface p-5 shadow-md" onSubmit={(e) => void submit(e)}>
          <Field label={t.auth.email}><Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label={t.auth.password} hint={register ? t.auth.passwordHint : undefined}>
            <Input type="password" required minLength={register ? 10 : 1} autoComplete={register ? "new-password" : "current-password"}
              value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {failure !== null && <p role="alert" className="text-[13px] text-danger">{error(failure)}</p>}
          {failure instanceof ApiError && failure.code === "cookie_blocked" && (
            <a className="block text-center text-[13px] text-accent-text underline" href={window.location.href} target="_blank" rel="noopener">{t.auth.openInNewTab}</a>
          )}
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>{register ? t.auth.signUp : t.auth.signIn}</Button>
          <Button variant="ghost" className="w-full" onClick={() => { setRegister(!register); setFailure(null); }}>
            {register ? t.auth.toSignIn : t.auth.toSignUp}
          </Button>
        </form>
        <div className="mx-auto mt-4 w-48"><LanguageSelect /></div>
      </motion.div>
    </main>
  );
}
