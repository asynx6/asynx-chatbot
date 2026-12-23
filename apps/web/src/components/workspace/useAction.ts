import { useState } from "react";
import { useI18n } from "@/i18n";

export function useAction() {
  const { error } = useI18n();
  const [failure, setFailure] = useState<string | null>(null);
  const attempt = async (action: () => Promise<unknown>) => {
    setFailure(null);
    try {
      await action();
      return true;
    } catch (e) {
      setFailure(error(e));
      return false;
    }
  };
  return { failure, attempt };
}
