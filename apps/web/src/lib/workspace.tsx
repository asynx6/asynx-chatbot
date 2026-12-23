import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Agent, AgentRun, Project, RunEvent, Skill, WorkFile } from "./types";
import { seedAgents, seedFiles, seedProjects, seedSkills } from "./seed";
import { api, request, save, server, toBase64, headers, type ServerFile } from "./api";
import { capabilities, checkProvider, runOnServer } from "./engine";
import { FILES_CHANGED } from "./events";
import { listModels, useSettings } from "./settings";
import { useToast } from "@/components/ui/Toast";

export const uid = (p = "id") => `${p}-${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;

interface Ctx {
  projects: Project[];
  skills: Skill[];
  agents: Agent[];
  runs: AgentRun[];
  files: WorkFile[];
  addProject: (p: Pick<Project, "name" | "description" | "instructions">) => string;
  updateProject: (id: string, patch: Partial<Project>) => void;
  removeProject: (id: string) => void;
  toggleSkill: (id: string) => Promise<void>;
  installing: Record<string, boolean>;
  addAgent: (a: Pick<Agent, "name" | "description" | "instructions" | "model" | "tools">) => string;
  updateAgent: (id: string, patch: Partial<Agent>) => void;
  removeAgent: (id: string) => void;
  startRun: (agentId: string, task: string) => string;
  cancelRun: (runId: string) => void;
  clearRuns: () => void;
  addFiles: (fs: File[]) => void;
  createFile: (name: string, content: string) => void;
  removeFile: (id: string) => void;
  renameFile: (id: string, name: string) => void;
}
const WsCtx = createContext<Ctx | null>(null);
export function useWorkspace() {
  const c = useContext(WsCtx);
  if (!c) throw new Error("WorkspaceProvider missing");
  return c;
}

interface Persisted {
  projects: Project[];
  skills: Skill[];
  agents: Agent[];
  runs: AgentRun[];
  files: WorkFile[];
}
const toWorkFile = (f: ServerFile): WorkFile => ({ id: f.name, name: f.name, size: f.size, type: f.type, modified: f.modified, content: f.content });

function load(): Persisted {
  const files = server.files.map(toWorkFile);
  const raw = server.state.workspace as Partial<Persisted> | undefined;
  if (raw) {
    return {
      projects: raw.projects ?? seedProjects(),
      skills: raw.skills ?? seedSkills(),
      agents: (raw.agents ?? seedAgents()).map((a: Agent) => ({ ...a, status: a.status === "running" ? "idle" : a.status })),
      runs: (raw.runs ?? []).map((r: AgentRun) => (r.status === "running" ? { ...r, status: "cancelled", endedAt: r.endedAt ?? Date.now() } : r)),
      files,
    };
  }
  // Server files are identified by name, so the sample projects refer to the sample files that way.
  const names = new Map(seedFiles().map((f) => [f.id, f.name]));
  const projects = seedProjects().map((p) => ({ ...p, fileIds: p.fileIds.map((id) => names.get(id) ?? id) }));
  return { projects, skills: seedSkills(), agents: seedAgents(), runs: [], files };
}

/** Uploads with real progress. */
function upload(file: File, progress: (percent: number) => void): Promise<void> {
  return toBase64(file).then(
    (data) =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", "/api/files");
        for (const [k, v] of Object.entries(headers(true))) xhr.setRequestHeader(k, v);
        xhr.upload.onprogress = (e) => e.lengthComputable && progress(Math.min(95, Math.round((e.loaded / e.total) * 100)));
        xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(xhr.status === 413 ? "Files can be up to 5 MB each, 100 MB in total." : "The server rejected the file.")));
        xhr.onerror = () => reject(new Error("Could not reach the server."));
        xhr.send(JSON.stringify({ name: file.name, data }));
      }),
  );
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Persisted>(load);
  const [installing, setInstalling] = useState<Record<string, boolean>>({});
  const timers = useRef<Record<string, number[]>>({});

  const { settings } = useSettings();
  const { toast } = useToast();
  const sref = useRef(settings);
  sref.current = settings;
  const aborts = useRef<Record<string, AbortController>>({});
  const images = useRef<Record<string, string>>({});

  const { projects, skills, agents, runs } = state;
  useEffect(() => {
    save("workspace", { projects, skills, agents, runs: runs.slice(0, 30) });
  }, [projects, skills, agents, runs]);

  const fail = useCallback((title: string, error: unknown) => toast({ title, description: (error as Error).message, kind: "error" }), [toast]);

  /** Re-reads the file list; images are fetched once per version for their previews. */
  const reload = useCallback(async () => {
    const files = (await api<ServerFile[]>("/api/files")).map(toWorkFile);
    for (const f of files.filter((x) => x.type.startsWith("image/"))) {
      const key = `${f.name}:${f.modified}`;
      images.current[key] ??= URL.createObjectURL(await (await request(`/api/files/raw?name=${encodeURIComponent(f.name)}`)).blob());
      f.url = images.current[key];
    }
    setState((s) => ({ ...s, files: [...s.files.filter((f) => f.uploading !== undefined && !files.some((x) => x.name === f.name)), ...files] }));
  }, []);

  useEffect(() => {
    const on = () => void reload().catch(() => {});
    on();
    window.addEventListener(FILES_CHANGED, on);
    return () => window.removeEventListener(FILES_CHANGED, on);
  }, [reload]);

  const patch = useCallback((fn: (s: Persisted) => Partial<Persisted>) => setState((s) => ({ ...s, ...fn(s) })), []);

  const addProject: Ctx["addProject"] = useCallback(
    (p) => {
      const id = uid("p");
      patch((s) => ({ projects: [{ id, ...p, color: s.projects.length % 6, updatedAt: Date.now(), fileIds: [] }, ...s.projects] }));
      return id;
    },
    [patch],
  );
  const updateProject = useCallback((id: string, pr: Partial<Project>) => patch((s) => ({ projects: s.projects.map((p) => (p.id === id ? { ...p, ...pr, updatedAt: Date.now() } : p)) })), [patch]);
  const removeProject = useCallback((id: string) => patch((s) => ({ projects: s.projects.filter((p) => p.id !== id) })), [patch]);

  const toggleSkill = useCallback(
    async (id: string) => {
      setInstalling((m) => ({ ...m, [id]: true }));
      await new Promise((r) => setTimeout(r, 900));
      patch((s) => ({ skills: s.skills.map((k) => (k.id === id ? { ...k, installed: !k.installed } : k)) }));
      setInstalling((m) => ({ ...m, [id]: false }));
    },
    [patch],
  );

  const addAgent: Ctx["addAgent"] = useCallback(
    (a) => {
      const id = uid("a");
      patch((s) => ({ agents: [...s.agents, { id, ...a, status: "idle", icon: "bot" }] }));
      return id;
    },
    [patch],
  );
  const updateAgent = useCallback((id: string, ag: Partial<Agent>) => patch((s) => ({ agents: s.agents.map((a) => (a.id === id ? { ...a, ...ag } : a)) })), [patch]);
  const removeAgent = useCallback((id: string) => patch((s) => ({ agents: s.agents.filter((a) => a.id !== id) })), [patch]);

  const mutateRun = useCallback((runId: string, fn: (r: AgentRun) => AgentRun) => setState((s) => ({ ...s, runs: s.runs.map((r) => (r.id === runId ? fn(r) : r)) })), []);

  /** Runs an agent with a connected model; the built-in demo engine keeps its scripted run. */
  const runAgent = useCallback(
    async (runId: string, agent: Agent, task: string) => {
      const st = sref.current;
      const model = listModels(st.providers).find((m) => m.value === agent.model);
      const ctrl = new AbortController();
      aborts.current[runId] = ctrl;
      let report = "";
      let count = 0;
      const ids = new Map<string, string>();
      const event = (e: RunEvent) => mutateRun(runId, (r) => ({ ...r, events: [...r.events, e], progress: Math.min(92, 8 + ++count * 9) }));
      const finish = (status: "done" | "error", label: string, detail?: string) => {
        mutateRun(runId, (r) => ({ ...r, status, endedAt: Date.now(), progress: status === "done" ? 100 : r.progress, events: [...r.events, { id: uid("e"), kind: status, label, detail, at: Date.now(), status }] }));
        setState((s) => ({ ...s, agents: s.agents.map((a) => (a.id === agent.id ? { ...a, status: status === "done" ? "idle" : "error" } : a)) }));
        if (sref.current.notifications.agentRuns) toast({ title: status === "done" ? "Agent run finished" : "Agent run failed", description: agent.name, kind: status === "done" ? "success" : "error" });
      };
      try {
        if (!model) throw new Error("This agent's model is not available. Choose another one in its settings.");
        checkProvider(model.provider);
        await runOnServer(
          {
            provider: { name: model.provider.name, baseUrl: model.provider.baseUrl, apiKey: model.provider.apiKey },
            model: model.id,
            system: [st.systemPrompt, `You are the agent "${agent.name}". ${agent.instructions}`, "Work autonomously with your tools, then finish with a concise report in Markdown."].join("\n\n"),
            messages: [{ role: "user", content: task }],
            temperature: st.temperature,
            maxTokens: st.maxTokens,
            stream: st.stream,
            capabilities: capabilities(st, agent.tools as ("search" | "files" | "terminal" | "code")[]),
            permissions: st.permissions,
          },
          ctrl.signal,
          (e) => {
            if (e.type === "step") {
              if (e.kind === "write") return;
              const id = uid("e");
              ids.set(e.id, id);
              event({ id, kind: e.kind, label: e.label, detail: e.detail, at: Date.now(), status: "running" });
            } else if (e.type === "stepEnd") {
              const id = ids.get(e.id);
              if (id) mutateRun(runId, (r) => ({ ...r, events: r.events.map((x) => (x.id === id ? { ...x, status: e.status } : x)) }));
            } else if (e.type === "text") report += e.delta;
          },
        );
        // The full report is kept as a file, where it can be previewed and downloaded.
        const name = `${agent.name.replace(/[^\w-]+/g, "-").toLowerCase()}-report-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.md`;
        await api("/api/files", "PUT", { name, data: await toBase64(new Blob([report])) });
        await reload();
        finish("done", "Run completed", `Report saved to ${name}`);
      } catch (e) {
        if (!ctrl.signal.aborted) finish("error", "Run stopped", (e as Error).message);
      } finally {
        delete aborts.current[runId];
      }
    },
    [mutateRun, reload, toast],
  );

  const startRun = useCallback(
    (agentId: string, task: string) => {
      const runId = uid("r");
      const agent = state.agents.find((a) => a.id === agentId);
      const t0 = Date.now();
      setState((s) => ({
        ...s,
        runs: [{ id: runId, agentId, task, status: "running", progress: 2, startedAt: t0, events: [] }, ...s.runs],
        agents: s.agents.map((a) => (a.id === agentId ? { ...a, status: "running", lastRunAt: t0 } : a)),
      }));

      const provider = agent && listModels(sref.current.providers).find((m) => m.value === agent.model)?.provider;
      if (agent && provider?.kind !== "demo") {
        void runAgent(runId, agent, task);
        return runId;
      }

      const willFail = /\b(fail|error|crash)\b/i.test(task);
      const tools = agent?.tools ?? [];
      type Plan = Omit<RunEvent, "id" | "at" | "status"> & { ms: number };
      const plan: Plan[] = [{ kind: "think", label: "Planning approach", detail: task.slice(0, 80), ms: 900 }];
      if (tools.includes("search")) plan.push({ kind: "search", label: "web.search", detail: `"${task.slice(0, 48)}"`, ms: 1300 }, { kind: "tool", label: "web.read", detail: "3 pages", ms: 1000 });
      if (tools.includes("files")) plan.push({ kind: "file", label: "files.list", detail: "workspace/", ms: 700 }, { kind: "file", label: "files.read", detail: "README.md", ms: 800 });
      if (tools.includes("terminal")) plan.push({ kind: "tool", label: "terminal.exec", detail: "npm test", ms: 1200 });
      if (tools.includes("code")) plan.push({ kind: "tool", label: "code.run", detail: "analysis.py", ms: 1100 });
      plan.push({ kind: "think", label: "Synthesizing results", ms: 900 });

      const ts: number[] = [];
      timers.current[runId] = ts;
      let at = 300;
      plan.forEach((p, idx) => {
        const evId = uid("e");
        const total = plan.length;
        const isFail = willFail && idx === Math.max(1, total - 2);
        ts.push(
          window.setTimeout(() => {
            mutateRun(runId, (r) => ({ ...r, events: [...r.events, { id: evId, kind: p.kind, label: p.label, detail: p.detail, at: Date.now(), status: "running" }], progress: Math.round((idx / total) * 100) + 4 }));
          }, at),
        );
        at += p.ms;
        ts.push(
          window.setTimeout(() => {
            mutateRun(runId, (r) => ({
              ...r,
              events: r.events.map((e) => (e.id === evId ? { ...e, status: isFail ? "error" : "done", detail: isFail ? "Exit code 1: command failed" : e.detail } : e)),
              progress: Math.round(((idx + 1) / total) * 100),
            }));
            if (isFail) finish("error", "Run stopped after a tool error");
          }, at),
        );
        at += 120;
      });
      function finish(status: "done" | "error", msg: string) {
        (timers.current[runId] ?? []).forEach(clearTimeout);
        delete timers.current[runId];
        setState((s) => ({
          ...s,
          runs: s.runs.map((r) =>
            r.id === runId
              ? { ...r, status, endedAt: Date.now(), progress: status === "done" ? 100 : r.progress, events: [...r.events, { id: uid("e"), kind: status === "done" ? "done" : "error", label: msg, at: Date.now(), status: status === "done" ? "done" : "error" }] }
              : r,
          ),
          agents: s.agents.map((a) => (a.id === agentId ? { ...a, status: status === "done" ? "idle" : "error" } : a)),
        }));
      }
      ts.push(window.setTimeout(() => finish("done", "Run completed"), at + 100));
      return runId;
    },
    [state.agents, mutateRun, runAgent],
  );

  const cancelRun = useCallback((runId: string) => {
    aborts.current[runId]?.abort();
    (timers.current[runId] ?? []).forEach(clearTimeout);
    delete timers.current[runId];
    setState((s) => {
      const run = s.runs.find((r) => r.id === runId);
      return {
        ...s,
        runs: s.runs.map((r) => (r.id === runId ? { ...r, status: "cancelled", endedAt: Date.now(), events: r.events.map((e) => (e.status === "running" ? { ...e, status: "error" as const, detail: "Cancelled" } : e)) } : r)),
        agents: s.agents.map((a) => (a.id === run?.agentId ? { ...a, status: "idle" } : a)),
      };
    });
  }, []);
  const clearRuns = useCallback(() => patch((s) => ({ runs: s.runs.filter((r) => r.status === "running") })), [patch]);

  const addFiles = useCallback(
    (fs: File[]) => {
      fs.forEach((file) => {
        const set = (patchFile: Partial<WorkFile>) => setState((s) => ({ ...s, files: s.files.map((f) => (f.id === file.name ? { ...f, ...patchFile } : f)) }));
        setState((s) => ({ ...s, files: [{ id: file.name, name: file.name, size: file.size, type: file.type || "application/octet-stream", modified: Date.now(), uploading: 0 }, ...s.files.filter((f) => f.name !== file.name)] }));
        upload(file, (p) => set({ uploading: p }))
          .catch((e) => {
            setState((s) => ({ ...s, files: s.files.filter((f) => f.id !== file.name) }));
            fail(`Could not upload ${file.name}`, e);
          })
          .then(() => (set({ uploading: undefined }), reload()))
          .catch(() => {});
      });
    },
    [fail, reload],
  );
  const createFile = useCallback(
    (name: string, content: string) =>
      void toBase64(new Blob([content]))
        .then((data) => api("/api/files", "PUT", { name, data }))
        .then(reload)
        .catch((e) => fail(`Could not save ${name}`, e)),
    [fail, reload],
  );
  const removeFile = useCallback(
    (id: string) => {
      patch((s) => ({ files: s.files.filter((f) => f.id !== id), projects: s.projects.map((p) => ({ ...p, fileIds: p.fileIds.filter((x) => x !== id) })) }));
      void api(`/api/files?name=${encodeURIComponent(id)}`, "DELETE").catch((e) => (fail("Could not delete the file", e), reload()));
    },
    [patch, fail, reload],
  );
  const renameFile = useCallback(
    (id: string, name: string) =>
      void api("/api/files/rename", "POST", { from: id, to: name })
        .then(() => patch((s) => ({ projects: s.projects.map((p) => ({ ...p, fileIds: p.fileIds.map((x) => (x === id ? name : x)) })) })))
        .then(reload)
        .catch((e) => fail("Could not rename the file", (e as { code?: string }).code === "file_exists" ? new Error("A file with that name already exists.") : e)),
    [patch, fail, reload],
  );

  const value = useMemo<Ctx>(
    () => ({ ...state, installing, addProject, updateProject, removeProject, toggleSkill, addAgent, updateAgent, removeAgent, startRun, cancelRun, clearRuns, addFiles, createFile, removeFile, renameFile }),
    [state, installing, addProject, updateProject, removeProject, toggleSkill, addAgent, updateAgent, removeAgent, startRun, cancelRun, clearRuns, addFiles, createFile, removeFile, renameFile],
  );
  return <WsCtx.Provider value={value}>{children}</WsCtx.Provider>;
}
