const key = (providerId: string) => `asynxchat.recent.${providerId}`;

export function recentModels(providerId: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(providerId)) ?? "[]");
    return Array.isArray(value) ? value.filter((m): m is string => typeof m === "string") : [];
  } catch {
    return [];
  }
}

export function rememberModel(providerId: string, model: string) {
  try {
    localStorage.setItem(key(providerId), JSON.stringify([model, ...recentModels(providerId).filter((m) => m !== model)].slice(0, 5)));
  } catch { /* recents are optional */ }
}
