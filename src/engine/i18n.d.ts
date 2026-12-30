export type Language = "en" | "ar";
export declare const LANGUAGE_STORAGE_KEY: string;
export declare const LANGUAGES: readonly Language[];
export declare function normalizeLanguage(value: unknown): Language;
export declare function languageDirection(language: unknown): "rtl" | "ltr";
export declare function languageLocale(language: unknown): string;
export declare function translateText(text: string, dictionary?: Record<string, string>): string;
export declare function applyLanguage(language: unknown, root?: Document): Language;
export declare function storedLanguage(): Language;
