// Pure settings-value coercion for the optimistic UI update.
// String settings (theme, availability window, profile name/avatar) must
// stay strings: Number("Mohamed") is NaN, which used to blank the profile
// until the database re-read landed. Only the minute settings are numeric.
export const STRING_SETTINGS = [
  "theme",
  "availability_start",
  "availability_end",
  "display_name",
  "profile_avatar",
  "language",
];

export function coerceSettingValue(key, value) {
  if (STRING_SETTINGS.includes(key)) return String(value ?? "");
  if (key === "available_days") {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed;
    } catch { /* fall through */ }
    return [];
  }
  return Number(value);
}

export function applySettingValue(settings, key, value) {
  return { ...settings, [key]: coerceSettingValue(key, value) };
}
