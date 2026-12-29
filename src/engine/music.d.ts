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
export const DEFAULT_LOOP_MODE: LoopMode;
export function normalizeLoopMode(saved: string | null | undefined): LoopMode;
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

export interface MusicPlaybackState {
  version: 1;
  trackId: string | null;
  positionSeconds: number;
  queueIds: string[];
  loopMode: LoopMode;
  kind: "music" | "soundscape";
}
export const MUSIC_PLAYBACK_PERSIST_INTERVAL_MS: number;
export function buildMusicPlaybackState(input?: {
  trackId?: string | null;
  positionSeconds?: number;
  queueIds?: readonly string[];
  loopMode?: string | null;
  kind?: string | null;
}): MusicPlaybackState;
export function parseMusicPlaybackState(raw: string | object | null | undefined): MusicPlaybackState | null;
export function resolveRestoredPlayback(
  saved: string | object | null | undefined,
  availableTrackIds: readonly string[],
  durationsById?: ReadonlyMap<string, number | null> | Record<string, number | null | undefined>,
): MusicPlaybackState;
export function shouldPersistPlaybackPosition(lastSavedAtMs: number, nowMs: number, intervalMs?: number): boolean;

export interface TrackPlayerState {
  selectedTrackId: string | null;
  loadedTrackId: string | null;
  pendingTrackId: string | null;
  playing: boolean;
  generation: number;
}

export type TrackPlayResult =
  | { status: "playing" | "paused" | "cancelled" | "stale" | "play-failed" | "restored" | "load-failed"; trackId: string }
  | { status: "not-found"; trackId: string; restoredTrackId: string | null }
  | { status: "ignored"; trackId: string | null };

export interface TrackPlayerAudioAdapter {
  play(): Promise<void>;
  pause(): void;
  fadeOutAndPause?: () => void;
  prepareResume?: () => void;
  loadSource(url: string): void;
  clearSource(): void;
  fadeIn?: (milliseconds: number) => void;
}

export interface TrackPlayer {
  play(trackId: string): Promise<TrackPlayResult>;
  restore(trackId: string): Promise<TrackPlayResult>;
  pause(): TrackPlayerState;
  dispose(): TrackPlayerState;
  handleTrackRemoved(trackId: string): boolean;
  retainTracks(validTrackIds: Iterable<string> | ReadonlySet<string>): boolean;
  markEnded(): boolean;
  handleAudioError(): boolean;
  hasLoadedSelection(): boolean;
  getState(): TrackPlayerState;
}

export function createTrackPlayer(options: {
  loadTrack: (trackId: string) => Promise<Blob | null>;
  createObjectUrl: (blob: Blob) => string;
  revokeObjectUrl: (url: string) => void;
  audio: TrackPlayerAudioAdapter;
  onChange?: (state: TrackPlayerState) => void;
}): TrackPlayer;
