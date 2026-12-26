import { useCallback, useEffect, useRef, useState } from "react";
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
  AUDIO_EXTENSIONS, formatBytes, formatTrackTime, nextLoopMode, nextTrackIndex,
  prevTrackIndex, totalTrackBytes,
} from "../engine/music.js";
import type { LoopMode } from "../engine/music.js";
import {
  MUSIC_CHANGED_EVENT, addTrack, deleteTrack, getTrack, listTracks,
} from "../lib/music-store";
import type { MusicTrackMeta } from "../lib/music-store";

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
    const saved = localStorage.getItem("studyflow-music-loop");
    return saved === "all" || saved === "one" ? saved : "off";
  } catch {
    return "off";
  }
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

  const reload = useCallback(async () => {
    try {
      setTracks(await listTracks());
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Your music library could not be loaded.");
    } finally {
      setLoading(false);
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
 * Focus Room ambience: generated soundscapes + the user's own music in one
 * Spotify-style player. Only one source plays at a time; soundscapes
 * crossfade, music fades, and everything stops when the component unmounts
 * (leaving the Focus Room).
 */
export function FocusAmbience({ onPlayingChange }: { onPlayingChange?: (playing: boolean) => void }) {
  const { tracks, loading: tracksLoading, error: tracksError, reload } = useMusicTracks();
  const [selectedProfile, setSelectedProfile] = useState<SoundscapeProfile>(readSavedProfile);
  const [soundscapePlaying, setSoundscapePlaying] = useState(false);
  const [volume, setVolume] = useState(readSavedVolume);
  const [lastKind, setLastKind] = useState<"soundscape" | "music">("soundscape");
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [trackPlaying, setTrackPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loopMode, setLoopMode] = useState<LoopMode>(readSavedLoopMode);
  const [error, setError] = useState("");

  const soundscapeRef = useRef<SoundscapeHandle | null>(null);
  const pendingStopsRef = useRef(new Map<SoundscapeHandle, number>());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const audioFadeRef = useRef<number | null>(null);
  const playTokenRef = useRef(0);
  const volumeRef = useRef(volume);
  const onPlayingChangeRef = useRef(onPlayingChange);
  onPlayingChangeRef.current = onPlayingChange;

  const playing = soundscapePlaying || trackPlaying;
  const currentTrack = tracks.find((track) => track.id === currentTrackId) ?? null;
  const selectedOption = SOUNDSCAPES.find((item) => item.id === selectedProfile) ?? SOUNDSCAPES[0];
  // The shared slider tops out at 70% (the soundscape safety limit from
  // before); music files use the full slider range, so 70% is full volume.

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

  const fadeAudioTo = useCallback((target: number, milliseconds: number, onDone?: () => void) => {
    const audio = audioRef.current;
    if (audioFadeRef.current !== null) window.clearInterval(audioFadeRef.current);
    if (!audio) {
      onDone?.();
      return;
    }
    const start = audio.volume;
    const steps = Math.max(1, Math.round(milliseconds / 30));
    let step = 0;
    audioFadeRef.current = window.setInterval(() => {
      step += 1;
      audio.volume = Math.min(1, Math.max(0, start + ((target - start) * step) / steps));
      if (step >= steps) {
        if (audioFadeRef.current !== null) window.clearInterval(audioFadeRef.current);
        audioFadeRef.current = null;
        onDone?.();
      }
    }, 30);
  }, []);

  const pauseMusic = useCallback(() => {
    const audio = audioRef.current;
    setTrackPlaying(false);
    if (audio && !audio.paused) {
      fadeAudioTo(0, 280, () => audio.pause());
    }
  }, [fadeAudioTo]);

  const currentTrackIdRef = useRef<string | null>(null);
  const trackPlayingRef = useRef(false);
  trackPlayingRef.current = trackPlaying;
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const loopModeRef = useRef(loopMode);
  loopModeRef.current = loopMode;

  const endedHandlerRef = useRef<() => void>(() => undefined);

  const playTrack = useCallback(async (track: MusicTrackMeta) => {
    const token = ++playTokenRef.current;
    stopSoundscape(0.8);
    setLastKind("music");
    setError("");

    let audio = audioRef.current;
    if (!audio) {
      audio = new Audio();
      audio.preload = "auto";
      audioRef.current = audio;
      audio.addEventListener("timeupdate", () => setPosition(audio?.currentTime ?? 0));
      audio.addEventListener("loadedmetadata", () => {
        if (audio && Number.isFinite(audio.duration)) setDuration(audio.duration);
      });
      audio.addEventListener("durationchange", () => {
        if (audio && Number.isFinite(audio.duration)) setDuration(audio.duration);
      });
      audio.addEventListener("ended", () => endedHandlerRef.current());
      audio.addEventListener("error", () => {
        if (audio?.src && currentTrackIdRef.current) {
          setTrackPlaying(false);
          setError("That track could not be played. Its format may not be supported by this device.");
        }
      });
    }

    // Same track already loaded: toggle pause/resume.
    if (currentTrackIdRef.current === track.id && audio.src) {
      if (trackPlayingRef.current) {
        pauseMusic();
      } else {
        audio.volume = 0;
        try {
          await audio.play();
          if (token !== playTokenRef.current) return;
          setTrackPlaying(true);
          fadeAudioTo(Math.min(1, volumeRef.current / MAX_VOLUME), 550);
        } catch {
          setError(`“${track.title}” could not be played. Its format may not be supported by this device.`);
        }
      }
      return;
    }

    const previousTrackId = currentTrackIdRef.current;
    setCurrentTrackId(track.id);
    currentTrackIdRef.current = track.id;
    setPosition(0);
    setDuration(track.duration ?? 0);
    setTrackPlaying(false);

    const record = await getTrack(track.id).catch(() => null);
    if (token !== playTokenRef.current) return;
    if (!record) {
      setCurrentTrackId(previousTrackId);
      currentTrackIdRef.current = previousTrackId;
      setError(`“${track.title}” could not be found on this device. It may have been deleted.`);
      void reload();
      return;
    }
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const url = URL.createObjectURL(record.blob);
    objectUrlRef.current = url;
    audio.src = url;
    audio.volume = 0;
    try {
      await audio.play();
    } catch {
      if (token === playTokenRef.current) {
        setError(`“${track.title}” could not be played. Its format may not be supported by this device.`);
      }
      return;
    }
    if (token !== playTokenRef.current) return;
    setTrackPlaying(true);
    fadeAudioTo(Math.min(1, volumeRef.current / MAX_VOLUME), 650);
  }, [fadeAudioTo, pauseMusic, reload, stopSoundscape]);

  endedHandlerRef.current = () => {
    const list = tracksRef.current;
    const index = list.findIndex((track) => track.id === currentTrackIdRef.current);
    const next = nextTrackIndex(index, list.length, loopModeRef.current, true);
    const audio = audioRef.current;
    if (next === -1) {
      setTrackPlaying(false);
      setPosition(0);
      if (audio) audio.currentTime = 0;
      return;
    }
    if (next === index && audio) {
      audio.currentTime = 0;
      void audio.play().catch(() => setTrackPlaying(false));
      return;
    }
    void playTrack(list[next]);
  };

  // Leaving the Focus Room stops everything.
  useEffect(() => {
    const pendingStops = pendingStopsRef.current;
    return () => {
      playTokenRef.current += 1;
      soundscapeRef.current?.stop(0.25);
      soundscapeRef.current = null;
      pendingStops.forEach((timer, handle) => {
        window.clearTimeout(timer);
        handle.stop(0.05);
      });
      pendingStops.clear();
      if (audioFadeRef.current !== null) window.clearInterval(audioFadeRef.current);
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
      }
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      onPlayingChangeRef.current?.(false);
    };
  }, []);

  function toggleSoundscape(profile: SoundscapeProfile) {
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
      const handle = createSoundscape(profile, 0, { fadeInSeconds: 0.25 });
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
    if (audio && trackPlayingRef.current) {
      if (audioFadeRef.current !== null) {
        window.clearInterval(audioFadeRef.current);
        audioFadeRef.current = null;
      }
      audio.volume = Math.min(1, next / MAX_VOLUME);
    }
  }

  function toggleNowPlaying() {
    if (lastKind === "music" && currentTrack) {
      void playTrack(currentTrack);
      return;
    }
    toggleSoundscape(selectedProfile);
  }

  function skip(direction: 1 | -1) {
    if (lastKind === "music" && currentTrack) {
      const index = tracks.findIndex((track) => track.id === currentTrack.id);
      if (direction === -1 && position > 3 && audioRef.current) {
        audioRef.current.currentTime = 0;
        setPosition(0);
        return;
      }
      const next = direction === 1
        ? nextTrackIndex(index, tracks.length, loopMode)
        : prevTrackIndex(index, tracks.length, loopMode);
      if (next === -1) {
        pauseMusic();
        if (audioRef.current) audioRef.current.currentTime = 0;
        setPosition(0);
        return;
      }
      void playTrack(tracks[next]);
      return;
    }
    const index = SOUNDSCAPES.findIndex((item) => item.id === selectedProfile);
    const next = SOUNDSCAPES[(index + direction + SOUNDSCAPES.length) % SOUNDSCAPES.length];
    selectProfile(next.id);
  }

  function cycleLoopMode() {
    const next = nextLoopMode(loopMode);
    setLoopMode(next);
    savePreference("studyflow-music-loop", next);
  }

  function seek(value: number) {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(value)) return;
    audio.currentTime = value;
    setPosition(value);
  }

  const nowPlayingMusic = lastKind === "music" && currentTrack !== null;
  const NowIcon = nowPlayingMusic ? Music : PROFILE_ICONS[selectedProfile];
  const displayDuration = duration > 0 ? duration : currentTrack?.duration ?? 0;

  return (
    <section className="panel ambience-panel amb-player" aria-label="Focus ambience and music">
      <div className="ambience-heading">
        <div>
          <div className="eyebrow">SET THE ATMOSPHERE</div>
          <h3>Ambience &amp; music</h3>
        </div>
        <div className={`ambience-status ${playing ? "on" : ""}`}>{playing ? "PLAYING" : "OFF"}</div>
      </div>
      <p className="ambience-copy">
        Generated soundscapes and your own music, all stored on this device. No streaming needed.
      </p>

      <div className="amb-section-head">
        <strong>Soundscapes</strong>
        <span>Generated offline</span>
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
                <Icon size={27} strokeWidth={1.7} />
                <span className="amb-card-play" aria-hidden="true">
                  {isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
                </span>
                {isPlaying && <Equalizer />}
              </span>
              <strong>{profile.label}</strong>
              <small>{isPlaying ? "Now playing" : profile.subtitle}</small>
            </button>
          );
        })}
      </div>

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
          {tracks.map((track) => {
            const isCurrent = track.id === currentTrackId;
            const isPlaying = isCurrent && trackPlaying;
            return (
              <div key={track.id} className={`amb-track ${isCurrent ? "active" : ""}`}>
                <button
                  type="button"
                  className={`amb-track-art ${trackArtClass(track.title)}`}
                  aria-label={`${isPlaying ? "Pause" : "Play"} ${track.title}`}
                  aria-pressed={isPlaying}
                  onClick={() => void playTrack(track)}
                >
                  <Music size={17} />
                  <span className="amb-track-play" aria-hidden="true">
                    {isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
                  </span>
                </button>
                <button type="button" className="amb-track-main" onClick={() => void playTrack(track)}>
                  <strong>{track.title}</strong>
                  <small>{isPlaying ? "Now playing" : `${formatTrackTime(track.duration)} · ${formatBytes(track.size)}`}</small>
                </button>
                {isPlaying ? <Equalizer /> : <span className="amb-track-time">{formatTrackTime(track.duration)}</span>}
              </div>
            );
          })}
        </div>
      )}

      {error && <div className="audio-error" role="status">{error}</div>}

      <div className={`amb-now-playing ${playing ? "is-playing" : ""}`}>
        <div className="amb-now-row">
          <span className={`amb-now-art ${nowPlayingMusic ? trackArtClass(currentTrack.title) : `amb-art-${selectedProfile}`}`}>
            <NowIcon size={19} />
          </span>
          <div className="amb-now-meta">
            <strong>{nowPlayingMusic ? currentTrack.title : selectedOption.label}</strong>
            <small>{nowPlayingMusic ? "My music" : selectedOption.subtitle}</small>
          </div>
          <div className="amb-now-controls">
            <button type="button" className="amb-control" aria-label={nowPlayingMusic ? "Previous track" : "Previous soundscape"} onClick={() => skip(-1)}>
              <SkipBack size={17} fill="currentColor" />
            </button>
            <button
              type="button"
              className="amb-play-button"
              aria-label={playing ? "Pause" : "Play"}
              aria-pressed={playing}
              onClick={toggleNowPlaying}
            >
              {playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}
            </button>
            <button type="button" className="amb-control" aria-label={nowPlayingMusic ? "Next track" : "Next soundscape"} onClick={() => skip(1)}>
              <SkipForward size={17} fill="currentColor" />
            </button>
            <button
              type="button"
              className={`amb-control amb-loop ${loopMode !== "off" ? "active" : ""}`}
              aria-label={`Loop: ${loopMode === "off" ? "off" : loopMode === "all" ? "all tracks" : "this track"}`}
              aria-pressed={loopMode !== "off"}
              title={nowPlayingMusic ? "Loop mode" : "Loop applies to your music"}
              disabled={!nowPlayingMusic}
              onClick={cycleLoopMode}
            >
              {loopMode === "one" ? <Repeat1 size={16} /> : <Repeat size={16} />}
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
              disabled={!displayDuration}
              aria-label="Seek"
              onChange={(event) => seek(Number(event.target.value))}
            />
            <span>{formatTrackTime(displayDuration || null)}</span>
          </div>
        ) : (
          <div className="amb-live-row">{soundscapePlaying ? "Generated live · seamless loop" : "Tap a soundscape or press play"}</div>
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
        <Headphones size={13} /> Sound stops automatically when you leave Focus Room.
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
        <span>Up to 60 MB per file · {AUDIO_EXTENSIONS.join(", ")}</span>
      </div>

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
                <strong>{item.name}</strong>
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
                <strong>{track.title}</strong>
                <small>
                  {formatTrackTime(track.duration)} · {formatBytes(track.size)} · Added{" "}
                  {new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(track.addedAt))}
                </small>
              </div>
              <button
                type="button"
                className="music-delete-button"
                aria-label={`Delete ${track.title}`}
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
