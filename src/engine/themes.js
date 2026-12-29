/** Color theme gallery. `id` stored in settings.theme, applied as
 *  <html data-theme="id">; CSS variables in app.css do the rest.
 *  Legacy "dark"/"light" map to Deep Tide / Paper. Original palettes. */
export const THEMES = [
  { id: "deep-tide", label: "Deep Tide", mode: "dark", description: "Deep teal water, calm mint light.", swatch: ["#0e1b1e", "#2dd4bf", "#99f6e4"] },
  { id: "vampire", label: "Vampire", mode: "dark", description: "Plum shadows with a pink bite.", swatch: ["#1d1024", "#e879a6", "#c084fc"] },
  { id: "fjord", label: "Fjord", mode: "dark", description: "Cold northern blue, quiet and clear.", swatch: ["#0d1622", "#5db4e8", "#bfe3f7"] },
  { id: "paper", label: "Paper", mode: "light", description: "Warm cream pages, terracotta ink.", swatch: ["#faf3e7", "#c96f4a", "#e8b48c"] },
  { id: "glacier", label: "Glacier", mode: "light", description: "Pale ice blue, crisp and bright.", swatch: ["#eef6fa", "#3a8fb7", "#a8d8ea"] },
  { id: "charcoal", label: "Charcoal", mode: "dark", description: "Soft charcoal warmed by amber.", swatch: ["#1a1a1c", "#f5b04c", "#ffd9a0"] },
  { id: "ink", label: "Ink", mode: "dark", description: "Midnight ink with cobalt highlights.", swatch: ["#0e1226", "#5b7fff", "#a5b8ff"] },
  { id: "sage", label: "Sage", mode: "light", description: "Gentle sage green on soft white.", swatch: ["#f2f5ee", "#7d9b76", "#c3d4ba"] },
  { id: "espresso", label: "Espresso", mode: "dark", description: "Dark roast browns, copper glow.", swatch: ["#1c130e", "#d08a4e", "#efc39a"] },
  { id: "obsidian", label: "Obsidian", mode: "dark", description: "Black glass, violet edge.", swatch: ["#100e16", "#a78bfa", "#d6c9ff"] },
  { id: "carbon", label: "Carbon", mode: "dark", description: "Graphite grey charged with lime.", swatch: ["#14161a", "#a3e635", "#d9f99d"] },
  { id: "storm", label: "Storm", mode: "dark", description: "Slate storm clouds, sky-blue breaks.", swatch: ["#161c24", "#7dd3fc", "#c7e8fb"] },
];

const LEGACY = { dark: "deep-tide", light: "paper", ocean: "fjord", violet: "obsidian", sunset: "espresso", rose: "vampire", forest: "sage" };

export function normalizeTheme(value) {
  if (typeof value === "string" && LEGACY[value]) return LEGACY[value];
  return THEMES.some((t) => t.id === value) ? value : "deep-tide";
}

export function isLightTheme(value) {
  return THEMES.find((t) => t.id === normalizeTheme(value)).mode === "light";
}

/**
 * Top-bar toggle: flip to a light/dark counterpart. `remembered` is the
 * theme the user last used on the other side (persisted by the app), so
 * Vampire -> light -> back returns to Vampire instead of resetting to
 * Deep Tide. A remembered theme on the same side (or unknown) is ignored.
 */
export function toggledTheme(value, remembered) {
  const wantLight = !isLightTheme(value);
  if (remembered && THEMES.some((t) => t.id === remembered) && isLightTheme(remembered) === wantLight) {
    return remembered;
  }
  return wantLight ? "paper" : "deep-tide";
}
