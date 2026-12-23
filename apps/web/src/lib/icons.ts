import { BarChart3, BookOpen, Bot, Code, Database, FileText, GitBranch, Globe, Image, Languages, Search, Shield, Terminal, Webhook, Wrench, type LucideIcon } from "lucide-react";

const map: Record<string, LucideIcon> = {
  globe: Globe,
  file: FileText,
  code: Code,
  git: GitBranch,
  database: Database,
  chart: BarChart3,
  terminal: Terminal,
  shield: Shield,
  webhook: Webhook,
  languages: Languages,
  image: Image,
  notebook: BookOpen,
  search: Search,
  bot: Bot,
};
export const iconFor = (key: string): LucideIcon => map[key] ?? Wrench;
