/** Dependency-free values, safe to include in the browser bundle. */
export const LANGUAGES = ["en", "id"] as const;
export type Language = (typeof LANGUAGES)[number];
