import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { confirmDialog } from "./ConfirmDialog";
import type { ElementType } from "react";
import {
  CheckCircle2, CircleAlert, CloudRain, Flame, Headphones, KeyboardMusic, ListMusic,
  LoaderCircle, MoonStar, Music, Pause, Piano, Play, Repeat, Repeat1, SkipBack,
  SkipForward, Trash2, Trees, Upload, Volume2, VolumeX, Waves, Wind,
} from "lucide-react";
import { createSoundscape, SOUNDSCAPES } from "../engine/soundscape.js";
import type { SoundscapeHandle, SoundscapeProfile } from "../engine/soundscape.js";
import {
  AUDIO_EXTENSIONS, buildMusicPlaybackState, createTrackPlayer, formatBytes, formatTrackTime,
  nextLoopMode, normalizeLoopMode, nextTrackIndex, parseMusicPlaybackState, prevTrackIndex,
  resolveRestoredPlayback, shouldPersistPlaybackPosition, totalTrackBytes,
} from "../engine/music.js";
import type { LoopMode, MusicPlaybackState, TrackPlayer, TrackPlayerState } from "../engine/music.js";
import {
  MUSIC_CHANGED_EVENT, addTrack, deleteTrack, getTrack, listTracks,
} from "../lib/music-store";
import type { MusicTrackMeta } from "../lib/music-store";
import {
  ambienceSectionOrder, buildMediaNotificationPayload,
  decideMediaNotificationAction,
} from "../engine/media-notification.js";
import { audioFormat, canonicalYoutubeWatchUrl, decodeBase64Bytes, safeAudioFileName } from "../engine/youtube-import.js";
import {
  listenMediaNotificationActions, syncMediaNotification, syncWebMediaSession,
  takePendingMediaNotificationActions,
} from "../lib/media-notification";

const PROFILE_ICONS: Record<SoundscapeProfile, ElementType> = {
  rain: CloudRain,
  ocean: Waves,
  forest: Trees,
  "soft-keys": KeyboardMusic,
  piano: Piano,
  fireplace: Flame,
  wind: Wind,
  night: MoonStar,
};

const MAX_VOLUME = 0.7;

function readSavedProfile(): SoundscapeProfile {
  try {
    const saved = localStorage.getItem("studyflow-soundscape");
    return SOUNDSCAPES.some((item) => item.id === saved) ? (saved as SoundscapeProfile) : "rain";
  } catch {
    return "rain";
  }
}

function readSavedVolume(): number {
  try {
    const saved = localStorage.getItem("studyflow-sound-volume");
    if (saved === null) return 0.24;
    const value = Number(saved);
    return Number.isFinite(value) ? Math.min(MAX_VOLUME, Math.max(0, value)) : 0.24;
  } catch {
    return 0.24;
  }
}

function readSavedLoopMode(): LoopMode {
  try {
    return normalizeLoopMode(localStorage.getItem("studyflow-music-loop"));
  } catch {
    return normalizeLoopMode(null);
  }
}

const PLAYBACK_STORAGE_KEY = "studyflow-music-playback";

function readSavedPlayback(): MusicPlaybackState | null {
  try {
    return parseMusicPlaybackState(localStorage.getItem(PLAYBACK_STORAGE_KEY));
  } catch {
    return null;
  }
}

// The legacy loop key stays authoritative when present (it is written on
// every loop change); the playback snapshot mirrors it for completeness.
function readInitialLoopMode(saved: MusicPlaybackState | null): LoopMode {
  try {
    const legacy = localStorage.getItem("studyflow-music-loop");
    if (legacy !== null) return normalizeLoopMode(legacy);
  } catch { /* fall through to the snapshot */ }
  return saved?.loopMode ?? readSavedLoopMode();
}

function savePreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Preference still applies for this run. */
  }
}

function trackArtClass(title: string): string {
  let hash = 0;
  for (let index = 0; index < title.length; index += 1) hash = (hash * 31 + title.charCodeAt(index)) >>> 0;
  return `amb-track-art-${hash % 6}`;
}

function Equalizer() {
  return (
    <span className="amb-eq" aria-hidden="true">
      <span /><span /><span /><span />
    </span>
  );
}

function useMusicTracks() {
  const [tracks, setTracks] = useState<MusicTrackMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Generation guard: overlapping reloads (add/delete events firing while a
  // slow list is in flight) must not let an older result overwrite a newer
  // one or clear the loading flag early.
  const reloadGenerationRef = useRef(0);

  const reload = useCallback(async () => {
    const generation = ++reloadGenerationRef.current;
    try {
      const next = await listTracks();
      if (generation !== reloadGenerationRef.current) return;
      setTracks(next);
      setError("");
    } catch (loadError) {
      if (generation !== reloadGenerationRef.current) return;
      setError(loadError instanceof Error ? loadError.message : "Your music library could not be loaded.");
    } finally {
      if (generation === reloadGenerationRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    const onChanged = () => void reload();
    window.addEventListener(MUSIC_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(MUSIC_CHANGED_EVENT, onChanged);
  }, [reload]);

  return { tracks, loading, error, reload };
}

/**
 * Focus Room ambience: real-recording soundscapes + the user's own music in one
 * Spotify-style player. Only one source plays at a time; soundscapes
 * crossfade, music fades, and everything stops when the component unmounts
 * (leaving the Focus Room).
 */
export function FocusAmbience({ onPlayingChange }: { onPlayingChange?: (playing: boolean) => void }) {
  const { tracks, loading: tracksLoading, error: tracksError, reload } = useMusicTracks();
  const [selectedProfile, setSelectedProfile] = useState<SoundscapeProfile>(readSavedProfile);
  const [soundscapePlaying, setSoundscapePlaying] = useState(false);
  const [volume, setVolume] = useState(readSavedVolume);
  // Previous session's playback snapshot (track/position/queue/loop),
  // read once: the track is restored paused once the library loads,
  // never auto-played. See the restore effect below.
  const [initialPlayback] = useState(readSavedPlayback);
  const [savedQueueIds] = useState<string[]>(() => initialPlayback?.queueIds ?? []);
  const [lastKind, setLastKind] = useState<"soundscape" | "music">(
    () => initialPlayback?.kind ?? "soundscape",
  );
  // Selected vs loaded vs pending track identity lives in the track
  // player (engine/music.js); this mirrors its snapshots for rendering.
  const [musicState, setMusicState] = useState<TrackPlayerState>({
    selectedTrackId: null, loadedTrackId: null, pendingTrackId: null, playing: false, generation: 0,
  });
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loopMode, setLoopMode] = useState<LoopMode>(() => readInitialLoopMode(initialPlayback));
  const [error, setError] = useState("");
  // Android media notification stays up while paused-after-playing so
  // the shade keeps a Play control; Stop (or leaving the Focus Room)
  // dismisses it. Separate id/channel from the timer notification.
  const [mediaActive, setMediaActive] = useState(false);

  const soundscapeRef = useRef<SoundscapeHandle | null>(null);
  const pendingStopsRef = useRef(new Map<SoundscapeHandle, number>());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioFadeRef = useRef<number | null>(null);
  const audioFadeGenerationRef = useRef(0);
  const playerRef = useRef<TrackPlayer | null>(null);
  const volumeRef = useRef(volume);
  const onPlayingChangeRef = useRef(onPlayingChange);
  onPlayingChangeRef.current = onPlayingChange;
  // Queue order is the saved order reconciled with the library: deleted
  // tracks drop out, newly added ones append. The list, Next/Prev and
  // auto-advance all walk this order.
  const orderedTracks = useMemo(() => {
    const byId = new Map(tracks.map((track) => [track.id, track]));
    return resolveRestoredPlayback({ queueIds: savedQueueIds }, tracks.map((track) => track.id))
      .queueIds.flatMap((id) => {
        const track = byId.get(id);
        return track ? [track] : [];
      });
  }, [tracks, savedQueueIds]);
  const orderedTracksRef = useRef(orderedTracks);
  orderedTracksRef.current = orderedTracks;
  const loopModeRef = useRef(loopMode);
  loopModeRef.current = loopMode;
  const endedHandlerRef = useRef<() => void>(() => undefined);
  // Playback persistence: positionRef mirrors `position` for flushes
  // from event handlers; restoreAttemptedRef gates every write until
  // the saved snapshot has been reconciled with the loaded library, so
  // mounting can never overwrite it with an empty selection.
  const positionRef = useRef(0);
  const restoreAttemptedRef = useRef(false);
  const lastPersistAtRef = useRef(0);
  const pendingRestoreRef = useRef<{ trackId: string; positionSeconds: number } | null>(null);
  const userChoseKindRef = useRef(false);
  type PersistOverrides = {
    trackId?: string | null;
    positionSeconds?: number;
    loopMode?: LoopMode;
    kind?: "music" | "soundscape";
  };
  const persistPlaybackRef = useRef<(overrides?: PersistOverrides) => void>(() => undefined);

  const currentTrackId = musicState.selectedTrackId;
  const pendingTrackId = musicState.pendingTrackId;
  const trackPlaying = musicState.playing;
  const playing = soundscapePlaying || trackPlaying;
  const currentTrack = tracks.find((track) => track.id === currentTrackId) ?? null;
  const selectedOption = SOUNDSCAPES.find((item) => item.id === selectedProfile) ?? SOUNDSCAPES[0];
  // The shared slider tops out at 70% (the soundscape safety limit from
  // before); music files use the full slider range, so 70% is full volume.

  function updatePosition(value: number) {
    positionRef.current = value;
    setPosition(value);
  }

  // Single write path for the playback snapshot. Reassigned every render
  // so flushes from stable handlers (timeupdate, pagehide, unmount)
  // always see the latest selection/queue/loop/kind.
  persistPlaybackRef.current = (overrides = {}) => {
    if (!restoreAttemptedRef.current) return;
    const trackId = overrides.trackId !== undefined ? overrides.trackId : currentTrackId;
    savePreference(PLAYBACK_STORAGE_KEY, JSON.stringify(buildMusicPlaybackState({
      trackId,
      positionSeconds: trackId
        ? overrides.positionSeconds ?? positionRef.current
        : 0,
      queueIds: orderedTracks.map((track) => track.id),
      loopMode: overrides.loopMode ?? loopMode,
      kind: overrides.kind ?? lastKind,
    })));
    lastPersistAtRef.current = Date.now();
  };

  // Selection/queue/loop/kind changes persist immediately; position
  // while playing is throttled in the timeupdate handler instead.
  const queueSignature = orderedTracks.map((track) => track.id).join("\n");
  useEffect(() => {
    persistPlaybackRef.current();
  }, [currentTrackId, loopMode, lastKind, queueSignature]);

  useEffect(() => {
    onPlayingChangeRef.current?.(playing);
  }, [playing]);

  const scheduleStop = useCallback((handle: SoundscapeHandle, delayMs: number) => {
    const timer = window.setTimeout(() => {
      pendingStopsRef.current.delete(handle);
      handle.stop(0.05);
    }, delayMs);
    pendingStopsRef.current.set(handle, timer);
  }, []);

  const stopSoundscape = useCallback((fadeSeconds = 0.55) => {
    const handle = soundscapeRef.current;
    soundscapeRef.current = null;
    setSoundscapePlaying(false);
    if (handle) {
      handle.fadeTo(0, fadeSeconds);
      scheduleStop(handle, fadeSeconds * 1000 + 60);
    }
  }, [scheduleStop]);

  // Clearing a fade bumps its generation so a completion callback from a
  // superseded fade (e.g. pause-then-quickly-play-another-track) can
  // never pause or otherwise touch the newer playback.
  const clearAudioFade = useCallback(() => {
    audioFadeGenerationRef.current += 1;
    if (audioFadeRef.current !== null) window.clearInterval(audioFadeRef.current);
    audioFadeRef.current = null;
  }, []);

  const fadeAudioTo = useCallback((target: number, milliseconds: number, onDone?: () => void) => {
    const audio = audioRef.current;
    clearAudioFade();
    if (!audio) {
      onDone?.();
      return;
    }
    const generation = audioFadeGenerationRef.current;
    const start = audio.volume;
    const steps = Math.max(1, Math.round(milliseconds / 30));
    let step = 0;
    audioFadeRef.current = window.setInterval(() => {
      if (generation !== audioFadeGenerationRef.current) return;
      step += 1;
      audio.volume = Math.min(1, Math.max(0, start + ((target - start) * step) / steps));
      if (step >= steps) {
        clearAudioFade();
        onDone?.();
      }
    }, 30);
  }, [clearAudioFade]);

  const ensureAudio = useCallback((): HTMLAudioElement => {
    let audio = audioRef.current;
    if (audio) return audio;
    audio = new Audio();
    audio.preload = "auto";
    audioRef.current = audio;
    // Position/duration only ever describe the loaded source, and only
    // while it is still the selected track; events from a previous
    // source during a switch are ignored.
    audio.addEventListener("timeupdate", () => {
      if (!playerRef.current?.hasLoadedSelection()) return;
      const current = audio?.currentTime ?? 0;
      updatePosition(current);
      // Throttled position checkpoint (pause/seek/hide/unmount flush
      // immediately), so a crash/restart resumes near where it stopped
      // without writing localStorage several times a second.
      if (shouldPersistPlaybackPosition(lastPersistAtRef.current, Date.now())) {
        persistPlaybackRef.current({ positionSeconds: current });
      }
    });
    const onDuration = () => {
      if (audio && playerRef.current?.hasLoadedSelection() && Number.isFinite(audio.duration)) {
        setDuration(audio.duration);
      }
    };
    audio.addEventListener("loadedmetadata", onDuration);
    audio.addEventListener("durationchange", onDuration);
    audio.addEventListener("ended", () => endedHandlerRef.current());
    audio.addEventListener("error", () => {
      if (playerRef.current?.handleAudioError()) {
        setError("That track could not be played. Its format may not be supported by this device.");
      }
    });
    return audio;
  }, []);

  // The player owns generation tokens, selected/loaded/pending identity
  // and the object URL lifecycle; the adapter below is the only place
  // that touches the real audio element.
  if (!playerRef.current) {
    playerRef.current = createTrackPlayer({
      loadTrack: async (trackId) => (await getTrack(trackId).catch(() => null))?.blob ?? null,
      createObjectUrl: (blob) => URL.createObjectURL(blob),
      revokeObjectUrl: (url) => URL.revokeObjectURL(url),
      onChange: setMusicState,
      audio: {
        play: () => ensureAudio().play(),
        pause: () => {
          clearAudioFade();
          audioRef.current?.pause();
        },
        fadeOutAndPause: () => {
          const audio = audioRef.current;
          if (audio && !audio.paused) fadeAudioTo(0, 280, () => audio.pause());
          else clearAudioFade();
        },
        prepareResume: () => {
          clearAudioFade();
          ensureAudio().volume = 0;
        },
        loadSource: (url) => {
          clearAudioFade();
          const audio = ensureAudio();
          audio.src = url;
          audio.volume = 0;
        },
        clearSource: () => {
          clearAudioFade();
          const audio = audioRef.current;
          if (audio) {
            audio.pause();
            audio.removeAttribute("src");
          }
        },
        fadeIn: (milliseconds) => {
          fadeAudioTo(Math.min(1, volumeRef.current / MAX_VOLUME), milliseconds);
        },
      },
    });
  }
  const player = playerRef.current;

  // Pausing also invalidates any pending load/resume, so a track that
  // was still starting cannot begin playing over a soundscape.
  const pauseMusic = useCallback(() => {
    playerRef.current?.pause();
    // Flush the exact pause position (timeupdate writes are throttled).
    persistPlaybackRef.current();
  }, []);

  const playTrack = useCallback(async (track: MusicTrackMeta) => {
    const trackPlayer = playerRef.current;
    if (!trackPlayer) return;
    const state = trackPlayer.getState();
    // A restored-but-not-yet-loaded track keeps its saved position:
    // pressing Play on it (even while its paused restore is still
    // loading, which play() would otherwise read as "cancel") starts
    // it at that position. Playing anything else supersedes the restore.
    const pendingRestore = pendingRestoreRef.current?.trackId === track.id
      ? pendingRestoreRef.current
      : null;
    if (!pendingRestore) pendingRestoreRef.current = null;
    const willLoad = state.pendingTrackId !== track.id && state.loadedTrackId !== track.id;
    const willStart = state.pendingTrackId !== track.id
      && !(state.loadedTrackId === track.id && state.selectedTrackId === track.id && state.playing);
    if (willStart) stopSoundscape(0.8);
    userChoseKindRef.current = true;
    setLastKind("music");
    setError("");
    if (willLoad) {
      updatePosition(pendingRestore?.positionSeconds ?? 0);
      setDuration(track.duration ?? 0);
    }
    let result = await trackPlayer.play(track.id);
    if (pendingRestore && result.status === "cancelled") {
      // That click cancelled the paused restore load; it meant Play.
      result = await trackPlayer.play(track.id);
    }
    if (pendingRestore && result.status === "playing") {
      const audio = audioRef.current;
      if (audio && trackPlayer.hasLoadedSelection() && pendingRestore.positionSeconds > 0) {
        try { audio.currentTime = pendingRestore.positionSeconds; } catch { /* seek on metadata */ }
        updatePosition(pendingRestore.positionSeconds);
      }
      pendingRestoreRef.current = null;
      persistPlaybackRef.current();
    } else if (result.status === "paused" || result.status === "cancelled") {
      persistPlaybackRef.current();
    }
    if (result.status === "not-found") {
      setError(`“${track.title}” could not be found on this device. It may have been deleted.`);
      // The previous selection was restored; show its real position.
      const audio = audioRef.current;
      const restored = orderedTracksRef.current.find((item) => item.id === result.restoredTrackId) ?? null;
      updatePosition(audio && trackPlayer.hasLoadedSelection() ? audio.currentTime : 0);
      setDuration(
        audio && trackPlayer.hasLoadedSelection() && Number.isFinite(audio.duration)
          ? audio.duration
          : restored?.duration ?? 0,
      );
      void reload();
    } else if (result.status === "play-failed") {
      setError(`“${track.title}” could not be played. Its format may not be supported by this device.`);
    }
    // "paused" / "cancelled" / "stale" need no message: the UI already
    // reflects the newer intent that superseded this call.
  }, [reload, stopSoundscape]);

  endedHandlerRef.current = () => {
    // Ignore a late "ended" from a previous source while a switch is
    // loading or the loaded source is no longer the selection.
    if (!player.markEnded()) return;
    const list = orderedTracksRef.current;
    const index = list.findIndex((track) => track.id === player.getState().selectedTrackId);
    const next = nextTrackIndex(index, list.length, loopModeRef.current, true);
    const audio = audioRef.current;
    if (next === -1) {
      updatePosition(0);
      if (audio) audio.currentTime = 0;
      persistPlaybackRef.current({ positionSeconds: 0 });
      return;
    }
    void playTrack(list[next]);
  };

  // If the selected/loaded track disappears from the library (deleted
  // in Settings or another window), stop it and clear the selection
  // instead of playing a track that no longer exists.
  useEffect(() => {
    if (tracksLoading) return;
    const hadSelection = player.getState().selectedTrackId !== null;
    if (player.retainTracks(tracks.map((track) => track.id))
      && hadSelection && player.getState().selectedTrackId === null) {
      pendingRestoreRef.current = null;
      updatePosition(0);
      setDuration(0);
    }
  }, [player, tracks, tracksLoading]);

  // Restore the previous session once the library is known: same track
  // selected and loaded PAUSED at its saved position (never auto-play),
  // queue order and loop mode already applied above. A saved track that
  // was deleted since simply clears the snapshot.
  useEffect(() => {
    // A library load error is not "track deleted": keep the snapshot
    // and retry when a later reload succeeds.
    if (tracksLoading || tracksError || restoreAttemptedRef.current) return;
    restoreAttemptedRef.current = true;
    const saved = initialPlayback;
    if (!saved?.trackId) {
      persistPlaybackRef.current({ trackId: null, positionSeconds: 0, kind: "soundscape" });
      if (lastKind !== "soundscape") setLastKind("soundscape");
      return;
    }
    const resolved = resolveRestoredPlayback(
      saved,
      tracks.map((track) => track.id),
      new Map(tracks.map((track) => [track.id, track.duration])),
    );
    if (!resolved.trackId) {
      setLastKind("soundscape");
      updatePosition(0);
      persistPlaybackRef.current({ trackId: null, positionSeconds: 0, kind: "soundscape" });
      return;
    }
    const track = tracks.find((item) => item.id === resolved.trackId) ?? null;
    // Don't override a soundscape the user already started while the
    // library was loading; the track still restores paused behind it.
    if (!userChoseKindRef.current) setLastKind(resolved.kind);
    updatePosition(resolved.positionSeconds);
    setDuration(track?.duration ?? 0);
    pendingRestoreRef.current = {
      trackId: resolved.trackId,
      positionSeconds: resolved.positionSeconds,
    };
    void player.restore(resolved.trackId).then((result) => {
      if (result.status === "restored") {
        if (player.getState().selectedTrackId !== resolved.trackId
          || !player.hasLoadedSelection()) return;
        const audio = audioRef.current;
        if (audio && resolved.positionSeconds > 0) {
          try { audio.currentTime = resolved.positionSeconds; } catch { /* seek on metadata */ }
        }
        updatePosition(resolved.positionSeconds);
        pendingRestoreRef.current = null;
        persistPlaybackRef.current({ positionSeconds: resolved.positionSeconds });
      } else if (result.status === "not-found" || result.status === "load-failed") {
        pendingRestoreRef.current = null;
        updatePosition(0);
        setDuration(0);
        setLastKind("soundscape");
        persistPlaybackRef.current({ trackId: null, positionSeconds: 0, kind: "soundscape" });
      }
      // "stale": the user already took over playback; their action
      // persists its own state (playTrack keeps the saved position).
    });
    // Runs once, when the library first loads successfully
    // (restoreAttemptedRef); later library changes go through
    // retainTracks/queue reconciliation instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks, tracksLoading, tracksError]);

  // Flush position when the app is backgrounded/closed, where unmount
  // cleanup may never run.
  useEffect(() => {
    const flush = () => {
      const audio = audioRef.current;
      const current = audio && playerRef.current?.hasLoadedSelection()
        ? audio.currentTime
        : positionRef.current;
      persistPlaybackRef.current({ positionSeconds: current });
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  // Leaving the Focus Room stops everything, including a track that is
  // still loading: dispose invalidates its generation, clears the
  // source, and only then revokes the object URL.
  useEffect(() => {
    const pendingStops = pendingStopsRef.current;
    return () => {
      // Remember where playback stopped before tearing the player down,
      // so returning (or restarting the app) restores it paused there.
      const audio = audioRef.current;
      persistPlaybackRef.current({
        positionSeconds: audio && player.hasLoadedSelection()
          ? audio.currentTime
          : positionRef.current,
      });
      player.dispose();
      soundscapeRef.current?.stop(0.25);
      soundscapeRef.current = null;
      pendingStops.forEach((timer, handle) => {
        window.clearTimeout(timer);
        handle.stop(0.05);
      });
      pendingStops.clear();
      onPlayingChangeRef.current?.(false);
    };
  }, [player]);

  function toggleSoundscape(profile: SoundscapeProfile) {
    userChoseKindRef.current = true;
    setSelectedProfile(profile);
    savePreference("studyflow-soundscape", profile);
    setLastKind("soundscape");
    setError("");
    if (soundscapePlaying && profile === selectedProfile) {
      stopSoundscape(0.55);
      return;
    }
    pauseMusic();
    const previous = soundscapeRef.current;
    soundscapeRef.current = null;
    try {
      const handle: SoundscapeHandle = createSoundscape(profile, 0, {
        fadeInSeconds: 0.25,
        onError: (loadError) => {
          // Async load/play failure: surface it and stop claiming the
          // soundscape is playing (only if this handle is still current).
          if (soundscapeRef.current === handle) {
            soundscapeRef.current = null;
            setSoundscapePlaying(false);
          }
          setError(loadError instanceof Error ? loadError.message : "That soundscape could not be loaded.");
        },
      });
      soundscapeRef.current = handle;
      handle.fadeTo(volumeRef.current, previous ? 1.15 : 0.9);
      if (previous) {
        previous.fadeTo(0, 1.15);
        scheduleStop(previous, 1250);
      }
      setSoundscapePlaying(true);
    } catch (audioError) {
      if (previous) scheduleStop(previous, 60);
      setSoundscapePlaying(false);
      setError(audioError instanceof Error ? audioError.message : "Could not start the focus ambience.");
    }
  }

  function selectProfile(profile: SoundscapeProfile) {
    if (soundscapePlaying) {
      toggleSoundscape(profile);
      return;
    }
    userChoseKindRef.current = true;
    setSelectedProfile(profile);
    savePreference("studyflow-soundscape", profile);
    setLastKind("soundscape");
  }

  function changeVolume(value: number) {
    const next = Math.min(MAX_VOLUME, Math.max(0, value));
    setVolume(next);
    volumeRef.current = next;
    savePreference("studyflow-sound-volume", String(next));
    soundscapeRef.current?.setVolume(next);
    const audio = audioRef.current;
    if (audio && trackPlaying) {
      clearAudioFade();
      audio.volume = Math.min(1, next / MAX_VOLUME);
    }
    // While a track is still loading, volumeRef alone is enough: the
    // fade-in reads the latest value when playback actually starts.
  }

  function toggleNowPlaying() {
    if (lastKind === "music" && currentTrack) {
      void playTrack(currentTrack);
      return;
    }
    toggleSoundscape(selectedProfile);
  }

  function skip(direction: 1 | -1, fromMediaControls = false) {
    if (lastKind === "music" && currentTrack) {
      const index = orderedTracks.findIndex((track) => track.id === currentTrack.id);
      if (direction === -1 && position > 3 && audioRef.current && player.hasLoadedSelection()) {
        audioRef.current.currentTime = 0;
        pendingRestoreRef.current = null;
        updatePosition(0);
        persistPlaybackRef.current({ positionSeconds: 0 });
        return;
      }
      const next = direction === 1
        ? nextTrackIndex(index, orderedTracks.length, loopMode)
        : prevTrackIndex(index, orderedTracks.length, loopMode);
      if (next === -1) {
        // Pausing here also cancels a still-loading start.
        pauseMusic();
        if (audioRef.current && player.hasLoadedSelection()) audioRef.current.currentTime = 0;
        pendingRestoreRef.current = null;
        updatePosition(0);
        persistPlaybackRef.current({ positionSeconds: 0 });
        return;
      }
      void playTrack(orderedTracks[next]);
      return;
    }
    const index = SOUNDSCAPES.findIndex((item) => item.id === selectedProfile);
    const next = SOUNDSCAPES[(index + direction + SOUNDSCAPES.length) % SOUNDSCAPES.length];
    // From system media controls, next/prev means "play that one" even
    // while paused; in-app buttons only change the selection when idle.
    if (fromMediaControls && !soundscapePlaying) toggleSoundscape(next.id);
    else selectProfile(next.id);
  }

  // --- Android media notification (shade + Web MediaSession) ---
  useEffect(() => {
    if (playing) setMediaActive(true);
  }, [playing]);
  useEffect(() => {
    // Selected track deleted from the library: nothing left to resume.
    if (mediaActive && lastKind === "music" && !currentTrack && !trackPlaying) {
      setMediaActive(false);
    }
  }, [mediaActive, lastKind, currentTrack, trackPlaying]);



  const stopPlayback = useCallback(() => {
    stopSoundscape(0.4);
    pauseMusic();
    // Stop (not just pause): rewind so the next Play starts the track
    // from the beginning, whether tapped in-app, in the Android shade,
    // or on Windows system media controls.
    const audio = audioRef.current;
    if (audio && playerRef.current?.hasLoadedSelection()) audio.currentTime = 0;
    pendingRestoreRef.current = null;
    updatePosition(0);
    persistPlaybackRef.current({ positionSeconds: 0 });
    setMediaActive(false);
  }, [pauseMusic, stopSoundscape]);

  const mediaHandlersRef = useRef({ toggleNowPlaying, skip, stopPlayback, playing });
  mediaHandlersRef.current = { toggleNowPlaying, skip, stopPlayback, playing };
  const mediaActiveRef = useRef(mediaActive);
  mediaActiveRef.current = mediaActive;

  const mediaPayload = buildMediaNotificationPayload({
    active: mediaActive,
    kind: lastKind,
    playing,
    title: lastKind === "music" ? currentTrack?.title ?? "" : selectedOption.label,
    subtitle: lastKind === "music" ? "" : selectedOption.subtitle,
    queueLength: tracks.length,
  });
  const mediaSignature = mediaPayload ? JSON.stringify(mediaPayload) : "null";
  useEffect(() => {
    const payload = mediaSignature === "null" ? null : JSON.parse(mediaSignature);
    void syncMediaNotification(payload);
    syncWebMediaSession(payload, {
      play: () => { if (!mediaHandlersRef.current.playing) mediaHandlersRef.current.toggleNowPlaying(); },
      pause: () => { if (mediaHandlersRef.current.playing) mediaHandlersRef.current.toggleNowPlaying(); },
      stop: () => mediaHandlersRef.current.stopPlayback(),
      next: () => mediaHandlersRef.current.skip(1, true),
      prev: () => mediaHandlersRef.current.skip(-1, true),
    });
  }, [mediaSignature]);
  // Music position for system media controls (best-effort layer).
  useEffect(() => {
    if (!mediaActive || lastKind !== "music" || !currentTrack) return;
    syncWebMediaSession(
      buildMediaNotificationPayload({
        active: true, kind: "music", playing,
        title: currentTrack.title, queueLength: tracks.length,
      }),
      {
        play: () => { if (!mediaHandlersRef.current.playing) mediaHandlersRef.current.toggleNowPlaying(); },
        pause: () => { if (mediaHandlersRef.current.playing) mediaHandlersRef.current.toggleNowPlaying(); },
        stop: () => mediaHandlersRef.current.stopPlayback(),
        next: () => mediaHandlersRef.current.skip(1, true),
        prev: () => mediaHandlersRef.current.skip(-1, true),
      },
      { positionSeconds: position, durationSeconds: duration > 0 ? duration : currentTrack.duration ?? 0 },
    );
  }, [mediaActive, lastKind, currentTrack, playing, position, duration, tracks.length]);
  // Leaving the Focus Room stops playback (existing behaviour), so the
  // media notification goes with it.
  useEffect(() => () => {
    void syncMediaNotification(null);
    syncWebMediaSession(null, {
      play: () => undefined, pause: () => undefined, stop: () => undefined,
      next: () => undefined, prev: () => undefined,
    });
  }, []);
  // Background actions (shade buttons / MediaSession) run the same
  // handlers as the in-app controls, without opening the app; the
  // native snapshot already flipped Playing/Paused at tap time.
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    const seenIds = new Set<string>();
    let lastAction = "";
    let lastActionAt = 0;
    const handle = (meta: { id?: string; action: string }) => {
      if (meta.id) {
        if (seenIds.has(meta.id)) return;
        seenIds.add(meta.id);
      } else {
        const at = Date.now();
        if (meta.action === lastAction && at - lastActionAt < 1500) return;
        lastAction = meta.action;
        lastActionAt = at;
      }
      const decision = decideMediaNotificationAction(meta.action, { active: mediaActiveRef.current });
      const handlers = mediaHandlersRef.current;
      if (decision === "toggle") handlers.toggleNowPlaying();
      else if (decision === "stop") handlers.stopPlayback();
      else if (decision === "next") handlers.skip(1, true);
      else if (decision === "prev") handlers.skip(-1, true);
    };
    void (async () => {
      unlisten = await listenMediaNotificationActions((action) => {
        handle(action);
        void takePendingMediaNotificationActions();
      });
      if (cancelled) { unlisten?.(); return; }
      for (const action of await takePendingMediaNotificationActions()) handle(action);
    })();
    return () => { cancelled = true; unlisten?.(); };
  }, []);

  function cycleLoopMode() {
    const next = nextLoopMode(loopMode);
    setLoopMode(next);
    savePreference("studyflow-music-loop", next);
    persistPlaybackRef.current({ loopMode: next });
  }

  function seek(value: number) {
    const audio = audioRef.current;
    // Never seek the previous track's source while a switch is loading.
    if (!audio || !Number.isFinite(value) || !player.hasLoadedSelection()) return;
    audio.currentTime = value;
    pendingRestoreRef.current = null;
    updatePosition(value);
    persistPlaybackRef.current({ positionSeconds: value });
  }

  const nowPlayingMusic = lastKind === "music" && currentTrack !== null;
  const musicLoading = pendingTrackId !== null;
  const NowIcon = nowPlayingMusic ? Music : PROFILE_ICONS[selectedProfile];
  const displayDuration = duration > 0 ? duration : currentTrack?.duration ?? 0;

  const soundscapesSection = (
    <>
      <div className="amb-section-head">
        <strong>Soundscapes</strong>
        <span>Real recordings · offline</span>
      </div>
      <div className="amb-grid">
        {SOUNDSCAPES.map((profile) => {
          const Icon = PROFILE_ICONS[profile.id];
          const isSelected = selectedProfile === profile.id;
          const isPlaying = isSelected && soundscapePlaying;
          return (
            <button
              key={profile.id}
              type="button"
              className={`amb-card ${isSelected ? "selected" : ""} ${isPlaying ? "playing" : ""}`}
              aria-pressed={isPlaying}
              aria-label={`${isPlaying ? "Pause" : "Play"} ${profile.label}`}
              onClick={() => toggleSoundscape(profile.id)}
            >
              <span className={`amb-art amb-art-${profile.id}`}>
                <Icon size={19} strokeWidth={1.7} />
              </span>
              <span className="amb-card-text">
                <strong>{profile.label}</strong>
                <small>{isPlaying ? "Now playing" : profile.subtitle}</small>
              </span>
              {isPlaying ? <Equalizer /> : (
                <span className="amb-card-play" aria-hidden="true">
                  <Play size={13} fill="currentColor" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
  const myMusicSection = (
    <>
      <div className="amb-section-head">
        <strong>My music</strong>
        <span>{tracks.length ? `${tracks.length} track${tracks.length === 1 ? "" : "s"} · ${formatBytes(totalTrackBytes(tracks))}` : "Your uploads"}</span>
      </div>
      {tracksLoading ? (
        <div className="amb-empty"><LoaderCircle size={16} className="amb-spin" /> Loading your music…</div>
      ) : tracksError ? (
        <div className="audio-error" role="status">{tracksError}</div>
      ) : tracks.length === 0 ? (
        <div className="amb-empty">
          <Music size={17} />
          <span>No music yet. Add your own songs in <strong>Settings → My music</strong> and they will appear here.</span>
        </div>
      ) : (
        <div className="amb-track-list">
          {orderedTracks.map((track) => {
            const isCurrent = track.id === currentTrackId;
            const isPlaying = isCurrent && trackPlaying;
            const isLoading = track.id === pendingTrackId;
            const actionLabel = isLoading
              ? `Cancel loading ${track.title}`
              : `${isPlaying ? "Pause" : "Play"} ${track.title}`;
            return (
              <div key={track.id} className={`amb-track ${isCurrent ? "active" : ""}`}>
                <button
                  type="button"
                  className={`amb-track-art ${trackArtClass(track.title)}`}
                  aria-label={actionLabel} data-no-translate-attrs
                  aria-pressed={isPlaying}
                  onClick={() => void playTrack(track)}
                >
                  <Music size={17} />
                  <span className="amb-track-play" aria-hidden="true">
                    {isLoading
                      ? <LoaderCircle size={13} className="amb-spin" />
                      : isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
                  </span>
                </button>
                <button type="button" className="amb-track-main" aria-label={actionLabel} data-no-translate-attrs onClick={() => void playTrack(track)}>
                  <strong data-no-translate dir="auto">{track.title}</strong>
                  <small>{isLoading ? "Loading…" : isPlaying ? "Now playing" : `${formatTrackTime(track.duration)} · ${formatBytes(track.size)}`}</small>
                </button>
                {isPlaying ? <Equalizer /> : <span className="amb-track-time">{formatTrackTime(track.duration)}</span>}
              </div>
            );
          })}
        </div>
      )}
    </>
  );

  return (
    <section className="panel ambience-panel amb-player" aria-label="Focus ambience and music">
      <div className="ambience-heading" data-tour="focus-ambience">
        <div>
          <div className="eyebrow">SET THE ATMOSPHERE</div>
          <h3>Ambience &amp; music</h3>
        </div>
        <div className={`ambience-status ${playing ? "on" : ""}`}>{playing ? "PLAYING" : musicLoading ? "LOADING" : "OFF"}</div>
      </div>
      <p className="ambience-copy">
        Real-recording soundscapes and your own music, all stored on this device. No streaming needed.
      </p>

      {ambienceSectionOrder(tracks.length).map((section) => (
        section === "music"
          ? <div key="music" className="amb-section amb-section-music">{myMusicSection}</div>
          : <div key="soundscapes" className="amb-section amb-section-soundscapes">{soundscapesSection}</div>
      ))}

      {error && <div className="audio-error" role="status">{error}</div>}

      <div className={`amb-now-playing ${playing ? "is-playing" : ""}`}>
        <div className="amb-now-row">
          <span className={`amb-now-art ${nowPlayingMusic ? trackArtClass(currentTrack.title) : `amb-art-${selectedProfile}`}`}>
            <NowIcon size={19} />
          </span>
          <div className="amb-now-meta">
            <strong data-no-translate={nowPlayingMusic || undefined} dir={nowPlayingMusic ? "auto" : undefined}>{nowPlayingMusic ? currentTrack.title : selectedOption.label}</strong>
            <small>{nowPlayingMusic ? "My music" : selectedOption.subtitle}</small>
          </div>
          <div className="amb-now-controls">
            <button type="button" className="amb-control" aria-label={nowPlayingMusic ? "Previous track" : "Previous soundscape"} onClick={() => skip(-1)}>
              <SkipBack size={17} fill="currentColor" />
            </button>
            <button
              type="button"
              className="amb-play-button"
              aria-label={playing ? "Pause" : musicLoading && nowPlayingMusic ? "Cancel loading" : "Play"}
              aria-pressed={playing}
              onClick={toggleNowPlaying}
            >
              {playing
                ? <Pause size={19} fill="currentColor" />
                : musicLoading && nowPlayingMusic
                  ? <LoaderCircle size={19} className="amb-spin" />
                  : <Play size={19} fill="currentColor" />}
            </button>
            <button type="button" className="amb-control" aria-label={nowPlayingMusic ? "Next track" : "Next soundscape"} onClick={() => skip(1)}>
              <SkipForward size={17} fill="currentColor" />
            </button>
            <button
              type="button"
              className={`amb-control amb-loop ${loopMode !== "off" ? "active" : ""}`}
              aria-label={`Loop: ${loopMode === "off" ? "off" : loopMode === "all" ? "all tracks" : "this track"}`}
              aria-pressed={loopMode !== "off"}
              title="Loop mode for your music queue"
              onClick={cycleLoopMode}
            >
              {loopMode === "one" ? <Repeat1 size={16} /> : <Repeat size={16} />}
              <span className="amb-loop-label">{loopMode === "all" ? "Loop all" : loopMode === "one" ? "Loop one" : "Loop off"}</span>
            </button>
          </div>
        </div>
        {nowPlayingMusic ? (
          <div className="amb-seek-row">
            <span>{formatTrackTime(position)}</span>
            <input
              type="range"
              min={0}
              max={Math.max(0, displayDuration)}
              step={0.1}
              value={Math.min(position, displayDuration || position)}
              disabled={!displayDuration || musicLoading}
              aria-label="Seek"
              onChange={(event) => seek(Number(event.target.value))}
            />
            <span>{formatTrackTime(displayDuration || null)}</span>
          </div>
        ) : (
          <div className="amb-live-row">{soundscapePlaying ? "Real recording · seamless loop" : "Tap a soundscape or press play"}</div>
        )}
        <label className="amb-volume-row">
          {volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
          <input
            type="range"
            min={0}
            max={70}
            step={1}
            value={Math.round(volume * 100)}
            aria-label="Volume"
            onChange={(event) => changeVolume(Number(event.target.value) / 100)}
          />
          <strong>{Math.round(volume * 100)}%</strong>
        </label>
      </div>

      <div className="audio-footnote">
        <Headphones size={13} /> Sound stops when you leave Focus Room; your track, position, queue and loop mode are remembered on this device.
      </div>
    </section>
  );
}

interface UploadStatus {
  name: string;
  state: "waiting" | "uploading" | "done" | "error";
  message?: string;
}

/** Settings section: upload, list and delete the user's own music. */
export function MyMusicSettings() {
  const { tracks, loading, error: loadError, reload } = useMusicTracks();
  const [uploads, setUploads] = useState<UploadStatus[]>([]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [ytUrl, setYtUrl] = useState("");
  const [ytBusy, setYtBusy] = useState(false);
  const [ytProgress, setYtProgress] = useState<number | null>(null);
  const [ytMessage, setYtMessage] = useState("");
  const [ytNamePrompt, setYtNamePrompt] = useState<{ watch: string; name: string } | null>(null);
  const [ytFetching, setYtFetching] = useState(false);

  async function handleYoutubeDownloadClick() {
    if (ytBusy || ytFetching) return;
    let watch: string;
    try { watch = canonicalYoutubeWatchUrl(ytUrl); }
    catch (e) { setYtMessage(e instanceof Error ? e.message : "Enter a valid YouTube link."); return; }
    setYtFetching(true); setYtMessage("Fetching video title…");
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const meta = await invoke<{ title: string; duration_seconds: number | null }>("youtube_video_metadata", { url: watch });
      setYtMessage("");
      setYtNamePrompt({ watch, name: meta.title });
    } catch (e) {
      setYtMessage(e instanceof Error ? e.message : String(e));
    } finally { setYtFetching(false); }
  }

  async function handleYoutubeImport(watch: string, chosenName: string) {
    if (ytBusy) return;
    setYtNamePrompt(null);
    setYtBusy(true); setYtProgress(0); setYtMessage("Downloading audio…");
    let unlisten: (() => void) | undefined;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const { listen } = await import("@tauri-apps/api/event");
      unlisten = await listen<number>("youtube-import-progress", (event) => setYtProgress(event.payload));
      const result = await invoke<{ title: string; base64: string; extension: string; mime_type: string }>("import_youtube_audio", { url: watch });
      const bytes = decodeBase64Bytes(result.base64);
      const format = audioFormat(result.extension) ?? { extension: "m4a", mimeType: result.mime_type || "audio/mp4" };
      const name = chosenName.trim() || result.title;
      const file = new File([bytes], safeAudioFileName(name, format.extension), { type: format.mimeType });
      await addTrack(file);
      setYtUrl(""); setYtMessage(`Added “${name}” to your library.`);
      await reload();
    } catch (e) {
      setYtMessage(e instanceof Error ? e.message : String(e));
    } finally {
      unlisten?.(); setYtBusy(false); setYtProgress(null);
    }
  }

  async function handleYoutubeCancel() {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("cancel_youtube_import");
      setYtMessage("Import cancelled.");
    } catch { /* already finished */ }
  }

  async function handleFiles(files: FileList | null) {
    const selected = files ? Array.from(files) : [];
    if (!selected.length || busy) return;
    setBusy(true);
    setActionError("");
    setUploads(selected.map((file) => ({ name: file.name, state: "waiting" })));
    for (let index = 0; index < selected.length; index += 1) {
      setUploads((current) => current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, state: "uploading" } : item));
      try {
        await addTrack(selected[index]);
        setUploads((current) => current.map((item, itemIndex) =>
          itemIndex === index ? { ...item, state: "done" } : item));
      } catch (uploadError) {
        setUploads((current) => current.map((item, itemIndex) =>
          itemIndex === index
            ? { ...item, state: "error", message: uploadError instanceof Error ? uploadError.message : "This file could not be added." }
            : item));
      }
    }
    setBusy(false);
    await reload();
  }

  async function handleDelete(track: MusicTrackMeta) {
    if (!await confirmDialog({title:"Remove track?",message:`Remove “${track.title}” from this device?`,confirmLabel:"Remove",danger:true})) return;
    setActionError("");
    try {
      await deleteTrack(track.id);
      // Don't leave a restore snapshot pointing at a deleted track.
      const saved = readSavedPlayback();
      if (saved?.trackId === track.id) {
        savePreference(PLAYBACK_STORAGE_KEY, JSON.stringify(buildMusicPlaybackState({
          ...saved,
          trackId: null,
          positionSeconds: 0,
          queueIds: saved.queueIds.filter((id) => id !== track.id),
          kind: "soundscape",
        })));
      }
      await reload();
    } catch (deleteError) {
      setActionError(deleteError instanceof Error ? deleteError.message : "That track could not be deleted.");
    }
  }

  const doneCount = uploads.filter((item) => item.state === "done" || item.state === "error").length;

  return (
    <section className="panel settings-section music-settings" aria-labelledby="my-music-heading">
      <div className="settings-section-head">
        <div className="settings-icon"><ListMusic size={18} /></div>
        <div>
          <h2 id="my-music-heading">My music</h2>
          <p>Upload your own songs and play them in the Focus Room, next to the soundscapes.</p>
        </div>
      </div>

      <div className="music-upload-row">
        <label className={`button primary small music-upload-button ${busy ? "disabled" : ""}`}>
          <Upload size={14} /> {busy ? `Adding… ${doneCount} of ${uploads.length}` : "Add music files"}
          <input
            type="file"
            accept={`audio/*,${AUDIO_EXTENSIONS.map((extension) => `.${extension}`).join(",")}`}
            multiple
            hidden
            disabled={busy}
            onChange={(event) => {
              void handleFiles(event.target.files);
              event.currentTarget.value = "";
            }}
          />
        </label>
        <span>No per-file size limit · {AUDIO_EXTENSIONS.join(", ")}</span>
      </div>

      <div className="music-upload-row yt-import-row">
        <input
          className="yt-link-input"
          type="url"
          aria-label="YouTube link"
          placeholder="Paste a YouTube link…"
          value={ytUrl}
          disabled={ytBusy || ytFetching}
          onChange={(event) => setYtUrl(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") void handleYoutubeDownloadClick(); }}
        />
        {ytBusy ? (
          <button type="button" className="button secondary small" onClick={() => void handleYoutubeCancel()}>
            Cancel{ytProgress !== null ? ` · ${Math.round(ytProgress)}%` : ""}
          </button>
        ) : (
          <button type="button" className="button primary small" disabled={!ytUrl.trim() || ytFetching} onClick={() => void handleYoutubeDownloadClick()}>
            {ytFetching ? "Fetching…" : "Download"}
          </button>
        )}
      </div>
      {ytBusy && ytProgress !== null && (
        <div className="music-note" role="status">Downloading… {Math.round(ytProgress)}%</div>
      )}
      {ytMessage && !ytBusy && <div className="music-note" role="status">{ytMessage}</div>}
      {ytNamePrompt && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setYtNamePrompt(null); }}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Name this track">
            <div className="modal-heading"><div><div className="eyebrow">MY MUSIC</div><h2>What should we name it?</h2></div></div>
            <form onSubmit={(e) => { e.preventDefault(); if (ytNamePrompt.name.trim()) void handleYoutubeImport(ytNamePrompt.watch, ytNamePrompt.name); }}>
              <label className="form-field"><span>Track name</span>
                <input autoFocus dir="auto" value={ytNamePrompt.name} maxLength={200}
                  onChange={(e) => setYtNamePrompt({ ...ytNamePrompt, name: e.target.value })} />
              </label>
              <div className="form-actions">
                <button type="button" className="button ghost" onClick={() => setYtNamePrompt(null)}>Cancel</button>
                <button type="submit" className="button primary" disabled={!ytNamePrompt.name.trim()}>Download</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="music-note">
        Music is stored <strong>on this device only</strong> and works offline. It is{" "}
        <strong>not included in the workspace backup</strong>, so keep your original files if you
        switch devices.
      </div>

      {uploads.length > 0 && (
        <ul className="music-upload-list" aria-live="polite">
          {uploads.map((item, index) => (
            <li key={`${item.name}-${index}`} className={item.state}>
              {item.state === "uploading" || item.state === "waiting"
                ? <LoaderCircle size={14} className={item.state === "uploading" ? "amb-spin" : ""} />
                : item.state === "done"
                  ? <CheckCircle2 size={14} />
                  : <CircleAlert size={14} />}
              <span>
                <strong data-no-translate dir="auto">{item.name}</strong>
                {item.state === "uploading" && <small>Adding…</small>}
                {item.state === "done" && <small>Added to your library</small>}
                {item.message && <small>{item.message}</small>}
              </span>
            </li>
          ))}
        </ul>
      )}

      {(loadError || actionError) && (
        <div className="audio-error" role="status">{actionError || loadError}</div>
      )}

      <div className="music-library-head">
        <strong>Your library</strong>
        <span>
          {tracks.length
            ? `${tracks.length} track${tracks.length === 1 ? "" : "s"} · ${formatBytes(totalTrackBytes(tracks))} stored on this device`
            : "Nothing here yet"}
        </span>
      </div>
      {loading ? (
        <div className="amb-empty"><LoaderCircle size={16} className="amb-spin" /> Loading your music…</div>
      ) : tracks.length === 0 ? (
        <div className="amb-empty">
          <Music size={17} />
          <span>No songs yet. Add a few files above and they will show up in the Focus Room player.</span>
        </div>
      ) : (
        <div className="music-track-list">
          {tracks.map((track) => (
            <div key={track.id} className="music-track-row">
              <span className={`amb-track-art ${trackArtClass(track.title)}`} aria-hidden="true">
                <Music size={17} />
              </span>
              <div className="music-track-meta">
                <strong data-no-translate dir="auto">{track.title}</strong>
                <small>
                  {formatTrackTime(track.duration)} · {formatBytes(track.size)} · Added{" "}
                  {new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(track.addedAt))}
                </small>
              </div>
              <button
                type="button"
                className="music-delete-button"
                aria-label={`Delete ${track.title}`} data-no-translate-attrs
                title="Delete from this device"
                onClick={() => void handleDelete(track)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
