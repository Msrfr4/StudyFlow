export type SoundscapeProfile = "rain" | "ocean" | "forest" | "soft-keys" | "piano" | "fireplace" | "wind" | "night";

export interface SoundscapeHandle {
  setVolume(value: number): void;
  /** Equal-power ramp to a new volume over `seconds`, for crossfades. */
  fadeTo(value: number, seconds?: number): void;
  /** Fade out over `fadeSeconds` (default 0.6) and release the audio context. */
  stop(fadeSeconds?: number): void;
}

export interface SoundscapeOption {
  id: SoundscapeProfile;
  label: string;
  subtitle: string;
}

export interface SoundscapeOptions {
  /** Seconds to fade in from silence when the soundscape starts. */
  fadeInSeconds?: number;
  onError?: (error: Error) => void;
}

export const SOUNDSCAPES: readonly SoundscapeOption[];
export function clampVolume(value: number): number;
export function fadeCurve(from: number, to: number, steps?: number): Float32Array;
export function createSoundscape(profile: SoundscapeProfile, initialVolume?: number, options?: SoundscapeOptions): SoundscapeHandle;
export declare function soundscapeFileUrl(profile: SoundscapeProfile): string;
