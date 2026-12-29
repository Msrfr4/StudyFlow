// Ambient soundscapes: real field/music recordings, bundled offline.
//
// Each profile is a seamless loop (45-75 s) edited from a real recording
// (Wikimedia Commons; public domain or CC BY — see
// docs/SOUNDSCAPE_CREDITS.md), crossfaded at the loop point, loudness
// normalized to about -23 LUFS, and encoded as Opus (64-80 kbps stereo).
// The files live in public/soundscapes/ and are generated at build time
// from scripts/soundscape-data-*.mjs (base64) by
// scripts/generate-soundscapes.mjs, because the push tooling is
// UTF-8-only. Playback uses a real <audio> element per soundscape, so
// Windows system media controls (SMTC + media keys) work for
// soundscapes exactly like they do for the user's own music.

const PROFILES = [
  { id: "rain", label: "Rain on glass", subtitle: "Real rain against a window" },
  { id: "ocean", label: "Quiet ocean", subtitle: "Waves on a fjord shore" },
  { id: "forest", label: "Forest dusk", subtitle: "Real forest ambience" },
  { id: "soft-keys", label: "Soft keys", subtitle: "Gentle ambient keys" },
  { id: "piano", label: "Gentle piano", subtitle: "Ambient neoclassical piano" },
  { id: "fireplace", label: "Fireplace", subtitle: "Crackling wood fire" },
  { id: "wind", label: "Slow wind", subtitle: "Wind through forest trees" },
  { id: "night", label: "Quiet night", subtitle: "Crickets and frogs at dusk" },
];

export const SOUNDSCAPES = PROFILES;

export function soundscapeFileUrl(profile) {
  return `soundscapes/${profile}.opus`;
}

export function clampVolume(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(1, Math.max(0, numeric));
}

// Equal-power fade curve between two gains. Crossfading two soundscapes
// with linear ramps dips in loudness halfway through; equal-power keeps
// the perceived level steady. Pure helper so it can be unit-tested.
export function fadeCurve(from, to, steps = 24) {
  const start = clampVolume(from);
  const end = clampVolume(to);
  const count = Math.max(2, Math.floor(steps) || 2);
  const values = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    const t = index / (count - 1);
    values[index] = Math.sqrt((1 - t) * start * start + t * end * end);
  }
  return values;
}

/**
 * Start a soundscape loop. Handle shape matches the old synthesized
 * engine: setVolume / fadeTo / stop, all click-free. Throws only when
 * audio elements are unavailable; load failures go to options.onError.
 */
export function createSoundscape(profile, initialVolume = 0.28, options = {}) {
  if (typeof Audio === "undefined") {
    throw new Error("Audio playback is not supported by this WebView.");
  }
  const audio = new Audio(soundscapeFileUrl(profile));
  audio.loop = true;
  audio.preload = "auto";
  let currentVolume = clampVolume(initialVolume);
  let stopped = false;
  let fadeTimer = null;

  const fadeInSeconds = Math.max(0, Number(options.fadeInSeconds ?? 1.4) || 0);
  audio.volume = fadeInSeconds > 0 ? 0 : currentVolume;
  if (typeof options.onError === "function") {
    audio.addEventListener("error", () => {
      if (!stopped) options.onError(new Error("That soundscape could not be loaded."));
    }, { once: true });
  }
  void audio.play().catch((error) => {
    if (!stopped && typeof options.onError === "function") options.onError(error);
  });

  function rampTo(target, seconds, onDone) {
    const curve = fadeCurve(audio.volume, target, Math.max(2, Math.round((seconds * 1000) / 30)));
    if (fadeTimer !== null) window.clearInterval(fadeTimer);
    let step = 0;
    fadeTimer = window.setInterval(() => {
      step += 1;
      audio.volume = curve[Math.min(step, curve.length - 1)];
      if (step >= curve.length - 1) {
        window.clearInterval(fadeTimer);
        fadeTimer = null;
        onDone?.();
      }
    }, 30);
  }

  function fadeTo(value, seconds = 1) {
    if (stopped) return;
    currentVolume = clampVolume(value);
    rampTo(currentVolume, Math.max(0.05, Number(seconds) || 1));
  }

  if (fadeInSeconds > 0 && currentVolume > 0) fadeTo(currentVolume, fadeInSeconds);

  return {
    setVolume(value) {
      if (stopped) return;
      if (fadeTimer !== null) window.clearInterval(fadeTimer);
      fadeTimer = null;
      currentVolume = clampVolume(value);
      audio.volume = currentVolume;
    },
    fadeTo,
    stop(fadeSeconds = 0.6) {
      if (stopped) return;
      stopped = true;
      const finish = () => {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      };
      const seconds = Math.max(0, Number(fadeSeconds) || 0);
      if (seconds === 0 || audio.volume === 0) {
        if (fadeTimer !== null) window.clearInterval(fadeTimer);
        finish();
        return;
      }
      rampTo(0, seconds, finish);
    },
  };
}
