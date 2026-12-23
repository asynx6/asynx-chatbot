import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { LANGUAGES, type Language } from "../../../../packages/shared/src/constants";
import { Select } from "../components/ui/Controls";
import { en, type Dictionary } from "./en";
import { id } from "./id";

const dictionaries: Record<Language, Dictionary> = { en, id };
const STORAGE_KEY = "asynxchat.language";

interface I18n {
  language: Language;
  t: Dictionary;
  setLanguage: (language: Language) => void;
  error: (error: unknown) => string;
}
const I18nContext = createContext<I18n | null>(null);

function initialLanguage(): Language {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === "en" || stored === "id") return stored;
  return navigator.language.toLowerCase().startsWith("id") ? "id" : "en";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(initialLanguage);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, language);
    document.documentElement.lang = language;
  }, [language]);
  const t = dictionaries[language];
  const error = (value: unknown) => {
    const code = typeof value === "string" ? value : (value as { code?: string } | null)?.code;
    return (t.errors as Record<string, string>)[code ?? ""] ?? t.errors.internal_error;
  };
  return <I18nContext value={{ language, t, setLanguage, error }}>{children}</I18nContext>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error("I18nProvider is missing");
  return value;
}

export function LanguageSelect({ onChange }: { onChange?: (language: Language) => void }) {
  const { language, setLanguage, t } = useI18n();
  return (
    <Select
      aria-label={t.common.language}
      value={language}
      onChange={(event) => {
        const next = event.target.value as Language;
        setLanguage(next);
        onChange?.(next);
      }}
    >
      {LANGUAGES.map((code) => <option key={code} value={code}>{code === "en" ? "English" : "Bahasa Indonesia"}</option>)}
    </Select>
  );
}
