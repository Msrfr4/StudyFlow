export type SoundscapeProfile = "rain" | "ocean" | "forest" | "soft-keys" | "piano" | "fireplace" | "wind" | "night";

export interface SoundscapeHandle {
  setVolume(value: number): void;
  stop(): void;
}

export interface SoundscapeOption {
  id: SoundscapeProfile;
  label: string;
  subtitle: string;
}

export const SOUNDSCAPES: readonly SoundscapeOption[];
export function clampVolume(value: number): number;
export function createSoundscape(profile: SoundscapeProfile, initialVolume?: number): SoundscapeHandle;
