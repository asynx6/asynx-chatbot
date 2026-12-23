/** Dependency-free values, safe to include in the browser bundle. */
export const LANGUAGES = ["en", "id"] as const;
export type Language = (typeof LANGUAGES)[number];

export const SKILL_PERMISSIONS = ["read_file", "write_file", "run_command", "web_search", "open_url"] as const;
export type SkillPermission = (typeof SKILL_PERMISSIONS)[number];

export const AGENT_TOOLS = ["files", "terminal", "web", "skills"] as const;
export type AgentTool = (typeof AGENT_TOOLS)[number];
