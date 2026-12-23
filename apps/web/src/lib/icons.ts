import { BarChart3, BookOpen, Blocks, Bot, Code, Database, FileText, GitBranch, Globe, Image, Languages, Search, Shield, Sparkles, Terminal, Webhook, Wrench, type LucideIcon } from "lucide-react";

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
  blocks: Blocks,
  sparkles: Sparkles,
};
export const iconFor = (key: string): LucideIcon => map[key] ?? Wrench;
