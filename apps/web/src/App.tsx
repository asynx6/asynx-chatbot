import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router";
import type { Settings as SettingsData, User } from "../../../packages/shared/src";
import { AppShell } from "./components/layout/AppShell";
import { Button } from "./components/ui/Button";
import { Spinner } from "./components/ui/Controls";
import { useI18n } from "./i18n";
import { api, ApiError } from "./lib/api";
import { clearThreads } from "./lib/runs";
import { ThemeContext, useAppliedTheme, useLocalTheme, type Theme } from "./lib/theme";
import { Activity } from "./pages/Activity";
import { Agents } from "./pages/Agents";
import { Auth } from "./pages/Auth";
import { Chat } from "./pages/Chat";
import { Files } from "./pages/Files";
import { Projects } from "./pages/Projects";
import { Providers } from "./pages/Providers";
import { Research } from "./pages/Research";
import { Settings } from "./pages/Settings";
import { Skills } from "./pages/Skills";
import { TerminalPage } from "./pages/TerminalPage";
import { Usage } from "./pages/Usage";

interface Me { user: User; settings: SettingsData; webSearch: boolean }

export function App() {
  const { t, error, setLanguage } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/api/me"), retry: false, staleTime: Infinity });
  const settings = me.data?.settings;
  const [theme, setLocalTheme] = useLocalTheme();
  useAppliedTheme(theme);

  useEffect(() => {
    if (!settings) return;
    setLanguage(settings.language);
    setLocalTheme(settings.theme);
  }, [settings?.language, settings?.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = async (patch: Partial<SettingsData>) => {
    const next = await api<SettingsData>("/api/settings", "PATCH", patch);
    queryClient.setQueryData<Me>(["me"], (current) => current && { ...current, settings: next });
  };
  const setTheme = (next: Theme) => {
    setLocalTheme(next);
    // Signed out, the choice stays in this browser.
    if (me.data) void change({ theme: next }).catch(() => {});
  };
  const signedOut = () => {
    clearThreads();
    queryClient.clear();
    void navigate("/");
    void me.refetch();
  };

  const content = () => {
    if (me.isPending) return <main className="flex h-full items-center justify-center"><Spinner size={20} /></main>;
    if (me.error instanceof ApiError && me.error.status === 401) {
      return <Auth onSignedIn={() => { queryClient.clear(); void me.refetch(); }} />;
    }
    if (!me.data) {
      return (
        <main className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-danger">{error(me.error)}</p>
          <Button onClick={() => void me.refetch()}>{t.common.retry}</Button>
        </main>
      );
    }
    return (
      <AppShell>
        <Routes>
          <Route path="/" element={<Chat />} />
          <Route path="/c/:id" element={<Chat />} />
          <Route path="/projects/:id?" element={<Projects />} />
          <Route path="/agents/:id?" element={<Agents />} />
          <Route path="/activity" element={<Activity />} />
          <Route path="/terminal" element={<TerminalPage />} />
          <Route path="/files" element={<Files />} />
          <Route path="/research" element={<Research webSearch={me.data.webSearch} />} />
          <Route path="/providers" element={<Providers />} />
          <Route path="/skills" element={<Skills />} />
          <Route path="/usage" element={<Usage />} />
          <Route path="/settings" element={<Settings user={me.data.user} settings={me.data.settings} webSearch={me.data.webSearch} onChange={change} onSignedOut={signedOut} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell>
    );
  };

  return <ThemeContext value={{ theme, setTheme }}>{content()}</ThemeContext>;
}
