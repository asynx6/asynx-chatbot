import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Provider } from "../../../../packages/shared/src";
import { api } from "./api";

export function useStored(key: string, initial: string) {
  const [, setVersion] = useState(0);
  const update = (next: string) => {
    localStorage.setItem(key, next);
    setVersion((v) => v + 1);
  };
  return [localStorage.getItem(key) ?? initial, update] as const;
}

export const useProviders = () => useQuery({ queryKey: ["providers"], queryFn: () => api<Provider[]>("/api/providers") });

/** The provider and model chosen for new messages, shared by every page that starts a run. */
export function useModelChoice() {
  const providers = useProviders();
  const [storedProvider, setProvider] = useStored("asynxchat.provider", "");
  const provider = providers.data?.find((p) => p.id === storedProvider) ?? providers.data?.[0];
  const [storedModel, setModel] = useStored(`asynxchat.model.${provider?.id}`, "");
  const model = storedModel || provider?.defaultModel || "";
  return { providers, provider, model, setProvider, setModel };
}
