import { splitSkills, useSkills } from "@/lib/skills";

/** Text in which the "/name" of an installed skill is blue. */
export function SkillText({ text }: { text: string }) {
  const { skills } = useSkills();
  return <>{splitSkills(text, skills).map((p, i) => (p.skill ? <span key={i} data-skill className="text-[var(--skill)]">{p.text}</span> : p.text))}</>;
}
