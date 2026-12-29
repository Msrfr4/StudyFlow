export const STRING_SETTINGS: string[];
export function coerceSettingValue(key: string, value: string): string | number | number[];
export function applySettingValue<T>(settings: T, key: string, value: string): T;
