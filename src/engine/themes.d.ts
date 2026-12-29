export interface ThemeOption { id: string; label: string; mode: "dark" | "light"; description: string; swatch: string[] }
export const THEMES: ThemeOption[];
export function normalizeTheme(value: unknown): string;
export function isLightTheme(value: unknown): boolean;
export function toggledTheme(value: unknown, remembered?: string | null): string;
