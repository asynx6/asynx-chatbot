import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router";
import type { Conversation, Settings as SettingsData, User } from "../../../packages/shared/src";
import { useI18n } from "./i18n";
import { api, ApiError } from "./lib/api";
import { clearThreads } from "./lib/runs";
import { Auth } from "./pages/Auth";
import { Chat } from "./pages/Chat";
import { Projects } from "./pages/Projects";
import { Providers } from "./pages/Providers";
import { Settings } from "./pages/Settings";
import { Skills } from "./pages/Skills";
import { Usage } from "./pages/Usage";

interface Me { user: User; settings: SettingsData; webSearch: boolean }

function Sidebar({ open }: { open: boolean }) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const query = useQuery({
    queryKey: ["conversations", search, archived],
    queryFn: () => api<Conversation[]>(`/api/conversations?q=${encodeURIComponent(search)}&archived=${archived}`),
  });
  return (
    <nav className={`sidebar ${open ? "open" : ""}`}>
      <strong className="brand">AsynxChat</strong>
      <NavLink to="/" end className="button">{t.nav.newChat}</NavLink>
      <input type="search" aria-label={t.nav.search} placeholder={t.nav.search} value={search} onChange={(e) => setSearch(e.target.value)} />
      <ul className="list history">
        {query.data?.map((c) => (
          <li key={c.id}>
            <NavLink to={`/c/${c.id}`} className="item">
              {c.pinned && <span aria-label={t.nav.pinned}>★ </span>}{c.title || t.nav.untitled}
            </NavLink>
          </li>
        ))}
        {query.data?.length === 0 && <li className="muted">{search ? t.nav.noResults : t.nav.noConversations}</li>}
      </ul>
      <button type="button" className="ghost small" aria-pressed={archived} onClick={() => setArchived(!archived)}>{t.nav.archived}</button>
      <NavLink to="/projects" className="item">{t.nav.projects}</NavLink>
      <NavLink to="/providers" className="item">{t.nav.providers}</NavLink>
      <NavLink to="/skills" className="item">{t.nav.skills}</NavLink>
      <NavLink to="/usage" className="item">{t.nav.usage}</NavLink>
      <NavLink to="/settings" className="item">{t.nav.settings}</NavLink>
    </nav>
  );
}

export function App() {
  const { t, error, setLanguage } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/api/me"), retry: false, staleTime: Infinity });
  const [menu, setMenu] = useState(false);
  const settings = me.data?.settings;

  useEffect(() => { if (settings) setLanguage(settings.language); }, [settings?.language]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.documentElement.dataset.theme = settings?.theme ?? "dark"; }, [settings?.theme]);
  useEffect(() => setMenu(false), [location.pathname]);

  const signedOut = () => {
    clearThreads();
    queryClient.clear();
    void navigate("/");
    void me.refetch();
  };
  if (me.isPending) return <main className="auth"><p className="muted">{t.common.loading}</p></main>;
  if (me.error instanceof ApiError && me.error.status === 401) {
    return <Auth onSignedIn={() => { queryClient.clear(); void me.refetch(); }} />;
  }
  if (!me.data) {
    return (
      <main className="auth">
        <div className="card">
          <p className="error">{error(me.error)}</p>
          <button type="button" onClick={() => void me.refetch()}>{t.common.retry}</button>
        </div>
      </main>
    );
  }

  const change = async (patch: Partial<SettingsData>) => {
    const next = await api<SettingsData>("/api/settings", "PATCH", patch);
    queryClient.setQueryData<Me>(["me"], (current) => current && { ...current, settings: next });
  };

  return (
    <div className="shell">
      <button type="button" className="menu-toggle ghost" aria-label={t.nav.menu} aria-expanded={menu} onClick={() => setMenu(!menu)}>☰</button>
      <Sidebar open={menu} />
      {menu && <div className="backdrop" onClick={() => setMenu(false)} />}
      <main className="content">
        <Routes>
          <Route path="/" element={<Chat />} />
          <Route path="/c/:id" element={<Chat />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/:id" element={<Projects />} />
          <Route path="/providers" element={<Providers />} />
          <Route path="/skills" element={<Skills />} />
          <Route path="/usage" element={<Usage />} />
          <Route path="/settings" element={<Settings user={me.data.user} settings={me.data.settings} webSearch={me.data.webSearch}
            onChange={change} onSignedOut={signedOut} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
