export type LoopMode = "off" | "all" | "one";

export interface AudioFileLike {
  name: string;
  size: number;
  type?: string;
}

export type AudioFileValidation = { ok: true } | { ok: false; error: string };

export const MAX_TRACK_BYTES: number;
export const AUDIO_EXTENSIONS: readonly string[];
export const LOOP_MODES: readonly LoopMode[];
export function fileExtension(name: string): string;
export function audioMimeType(name: string, type?: string): string;
export function stripExtension(name: string): string;
export function validateAudioFile(file: AudioFileLike | null | undefined): AudioFileValidation;
export function formatBytes(bytes: number): string;
export function formatTrackTime(seconds: number | null | undefined): string;
export function nextLoopMode(mode: LoopMode): LoopMode;
export function nextTrackIndex(current: number, count: number, loopMode?: LoopMode, autoAdvance?: boolean): number;
export function prevTrackIndex(current: number, count: number, loopMode?: LoopMode): number;
export function totalTrackBytes(tracks: readonly { size?: number }[]): number;
