// Ambient soundscapes, synthesized live with the Web Audio API.
//
// Quality notes (why this sounds better than plain looped white noise):
// - Noise is pink (Paul Kellet's filter) or brown, generated independently
//   per stereo channel so the image is wide instead of mono-in-the-middle.
// - Loop buffers are made seamless by crossfading the tail into the head,
//   so there is no click or pulse every few seconds.
// - A generated-impulse convolver gives notes, chirps and crackles a soft
//   room around them instead of sounding pasted on top of the noise.
// - Layers drift: stereo panners and filter frequencies move on slow LFOs,
//   and one-shot details (droplets, crackles, birds, crickets) are placed
//   at random stereo positions with humanized timing and velocity.
// - Everything runs through a gentle compressor and fades in/out, so
//   starting, stopping and crossfading between profiles never clicks.
//
// Everything is generated on-device: no downloads, no streaming, offline.

const PROFILES = [
  { id: "rain", label: "Rain on glass", subtitle: "Soft, steady rainfall" },
  { id: "ocean", label: "Quiet ocean", subtitle: "Slow rolling waves" },
  { id: "forest", label: "Forest dusk", subtitle: "Warm natural ambience" },
  { id: "soft-keys", label: "Soft keys", subtitle: "Original ambient music" },
  { id: "piano", label: "Gentle piano", subtitle: "Soft, slow piano notes" },
  { id: "fireplace", label: "Fireplace", subtitle: "Warm crackling fire" },
  { id: "wind", label: "Slow wind", subtitle: "Soft moving air" },
  { id: "night", label: "Quiet night", subtitle: "Crickets under still air" },
];

export const SOUNDSCAPES = PROFILES;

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

const randomBetween = (min, max) => min + Math.random() * (max - min);

// One channel of coloured noise. Pink uses Paul Kellet's refined filter
// (a bank of one-pole lowpasses approximating a 1/f spectrum, which is
// what rain, surf and leaves actually sound like). Brown integrates white
// noise with a leak and soft-clips so it stays warm without booming.
function fillNoiseChannel(data, color) {
  let b0 = 0; let b1 = 0; let b2 = 0; let b3 = 0; let b4 = 0; let b5 = 0; let b6 = 0;
  let brown = 0;
  for (let index = 0; index < data.length; index += 1) {
    const white = Math.random() * 2 - 1;
    if (color === "pink") {
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
      data[index] = pink;
    } else if (color === "brown") {
      brown = (brown + 0.02 * white) / 1.02;
      data[index] = Math.tanh(brown * 3.4) * 0.72;
    } else {
      data[index] = white * 0.5;
    }
  }
}

// Stereo noise buffer whose loop point is inaudible: we generate a little
// extra audio and crossfade the tail back over the head, so the sample
// after the last one is exactly the next sample the generator produced.
function createNoiseBuffer(context, color = "pink", seconds = 6) {
  const sampleRate = context.sampleRate;
  const length = Math.floor(sampleRate * seconds);
  const fade = Math.floor(sampleRate * 0.75);
  const buffer = context.createBuffer(2, length, sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const generated = new Float32Array(length + fade);
    fillNoiseChannel(generated, color);
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < length; index += 1) {
      if (index < fade) {
        const t = index / fade;
        data[index] = generated[index] * t + generated[length + index] * (1 - t);
      } else {
        data[index] = generated[index];
      }
    }
  }
  return buffer;
}

// Warm room impulse: stereo noise with an exponential decay, lightly
// lowpassed by one-pole smoothing so the tail is soft, not hissy.
function createImpulseBuffer(context, seconds = 2.8, decay = 2.6) {
  const sampleRate = context.sampleRate;
  const length = Math.floor(sampleRate * seconds);
  const buffer = context.createBuffer(2, length, sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let smoothed = 0;
    for (let index = 0; index < length; index += 1) {
      const white = Math.random() * 2 - 1;
      smoothed += 0.32 * (white - smoothed);
      data[index] = smoothed * Math.pow(1 - index / length, decay);
    }
  }
  return buffer;
}

export function createSoundscape(profile, initialVolume = 0.28, options = {}) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error("Audio playback is not supported by this WebView.");

  const context = new AudioContextClass();
  const nodes = [];
  const timers = [];
  let stopped = false;
  let currentVolume = clampVolume(initialVolume);

  // Graph: layers -> bus (dry) + reverb send -> fade -> master -> compressor.
  // Keeping fade and master separate lets stop()/crossfades work without
  // fighting the user's volume setting.
  const bus = context.createGain();
  const fadeGain = context.createGain();
  const master = context.createGain();
  const compressor = context.createDynamicsCompressor();
  const convolver = context.createConvolver();
  const reverbReturn = context.createGain();
  const reverbInput = context.createGain();

  convolver.buffer = createImpulseBuffer(context);
  reverbReturn.gain.value = 0.55;
  fadeGain.gain.value = 0;
  master.gain.value = currentVolume;
  compressor.threshold.value = -22;
  compressor.knee.value = 20;
  compressor.ratio.value = 3.5;
  compressor.attack.value = 0.015;
  compressor.release.value = 0.4;

  bus.connect(fadeGain);
  reverbInput.connect(convolver);
  convolver.connect(reverbReturn);
  reverbReturn.connect(fadeGain);
  fadeGain.connect(master);
  master.connect(compressor);
  compressor.connect(context.destination);
  nodes.push(bus, fadeGain, master, compressor, convolver, reverbReturn, reverbInput);

  const fadeInSeconds = Math.max(0, Number(options.fadeInSeconds ?? 1.4) || 0);
  fadeGain.gain.setValueAtTime(0, context.currentTime);
  fadeGain.gain.linearRampToValueAtTime(1, context.currentTime + Math.max(0.05, fadeInSeconds));

  const noiseBuffers = new Map();
  function noiseBuffer(color) {
    if (!noiseBuffers.has(color)) noiseBuffers.set(color, createNoiseBuffer(context, color));
    return noiseBuffers.get(color);
  }

  // Connect a node to the dry bus and, optionally, a reverb send.
  function send(node, wet = 0) {
    node.connect(bus);
    if (wet > 0) {
      const sendGain = context.createGain();
      sendGain.gain.value = wet;
      node.connect(sendGain);
      sendGain.connect(reverbInput);
      nodes.push(sendGain);
    }
    return node;
  }

  function makePanner(pan = 0) {
    if (typeof context.createStereoPanner === "function") {
      const panner = context.createStereoPanner();
      panner.pan.value = Math.min(1, Math.max(-1, pan));
      nodes.push(panner);
      return panner;
    }
    const fallback = context.createGain();
    nodes.push(fallback);
    return fallback;
  }

  // Slow sine LFO onto any AudioParam, centred on its current value.
  function lfo(param, depth, rate, phaseSeconds = 0) {
    const oscillator = context.createOscillator();
    const modulation = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = rate;
    modulation.gain.value = depth;
    oscillator.connect(modulation);
    modulation.connect(param);
    oscillator.start(context.currentTime + phaseSeconds);
    nodes.push(oscillator, modulation);
    return oscillator;
  }

  // A looping stereo noise layer with filters, level breathing and a
  // slowly drifting stereo position.
  function noiseLayer({ color = "pink", gain = 0.15, filters = [], pan = 0, panDepth = 0, panRate = 0.03, pulseDepth = 0, pulseRate = 0.06, filterLfo = null, wet = 0, playbackRate = 1 }) {
    const source = context.createBufferSource();
    source.buffer = noiseBuffer(color);
    source.loop = true;
    source.playbackRate.value = playbackRate;
    let previous = source;
    const filterNodes = [];
    for (const definition of filters) {
      const filter = context.createBiquadFilter();
      filter.type = definition.type;
      filter.frequency.value = definition.frequency;
      if (definition.q) filter.Q.value = definition.q;
      previous.connect(filter);
      previous = filter;
      filterNodes.push(filter);
    }
    const layerGain = context.createGain();
    layerGain.gain.value = gain;
    const panner = makePanner(pan);
    previous.connect(layerGain);
    layerGain.connect(panner);
    send(panner, wet);
    // Random start offset so layers sharing a buffer never line up.
    source.start(0, Math.random() * 4);
    nodes.push(source, layerGain, ...filterNodes);
    if (pulseDepth > 0) lfo(layerGain.gain, Math.min(pulseDepth, gain * 0.9), pulseRate);
    if (panDepth > 0 && panner.pan) lfo(panner.pan, panDepth, panRate);
    if (filterLfo && filterNodes[filterLfo.index || 0]) {
      lfo(filterNodes[filterLfo.index || 0].frequency, filterLfo.depth, filterLfo.rate);
    }
    return { source, layerGain, filters: filterNodes, panner };
  }

  // Short filtered-noise one-shot (droplet, crackle, hammer, pop) placed
  // somewhere in the stereo field.
  function noiseBurst({ frequency = 2000, q = 0.9, peak = 0.03, decay = 0.06, pan = randomBetween(-0.8, 0.8), wet = 0.25, type = "bandpass" }) {
    if (stopped || context.state === "closed") return;
    const now = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = noiseBuffer("white");
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), now + 0.004);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    const panner = makePanner(pan);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(panner);
    send(panner, wet);
    source.start(now, Math.random() * 4);
    source.stop(now + decay + 0.05);
    source.onended = () => {
      for (const node of [source, filter, envelope, panner]) {
        try { node.disconnect(); } catch { /* already gone */ }
      }
    };
  }

  // Schedule a repeating one-shot with jittered timing. The first delay is
  // separate so e.g. thunder does not strike the moment rain starts.
  function repeat(callback, minDelay, maxDelay, firstDelay = null) {
    const schedule = (delay) => {
      timers.push(window.setTimeout(() => {
        if (stopped || context.state === "closed") return;
        callback();
        schedule(randomBetween(minDelay, maxDelay));
      }, delay));
    };
    schedule(firstDelay ?? randomBetween(minDelay, maxDelay));
  }

  function pad(frequencies, level, wet = 0.3) {
    frequencies.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const panner = makePanner(frequencies.length > 1 ? -0.4 + (0.8 * index) / (frequencies.length - 1) : 0);
      oscillator.type = index === 0 ? "sine" : "triangle";
      oscillator.frequency.value = frequency;
      oscillator.detune.value = index % 2 === 0 ? -3 : 3;
      gain.gain.value = level / frequencies.length;
      oscillator.connect(gain);
      gain.connect(panner);
      send(panner, wet);
      oscillator.start();
      nodes.push(oscillator, gain);
      lfo(gain.gain, (level / frequencies.length) * 0.35, 0.03 + index * 0.017);
    });
  }

  // FM "Rhodes" note: a sine carrier whose brightness (modulation index)
  // decays quickly, leaving the mellow bell-like sustain of an electric
  // piano instead of a plain oscillator chord.
  function rhodesNote(frequency, { velocity = 1, pan = 0, when = 0 } = {}) {
    const now = context.currentTime + when;
    const carrier = context.createOscillator();
    const modulator = context.createOscillator();
    const modGain = context.createGain();
    const envelope = context.createGain();
    const tone = context.createBiquadFilter();
    const panner = makePanner(pan);
    carrier.type = "sine";
    carrier.frequency.value = frequency;
    modulator.type = "sine";
    modulator.frequency.value = frequency * 2.99;
    modGain.gain.setValueAtTime(frequency * 1.7 * velocity, now);
    modGain.gain.exponentialRampToValueAtTime(frequency * 0.12, now + 1.4);
    tone.type = "lowpass";
    tone.frequency.value = 2600;
    const peak = 0.045 * velocity;
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(peak, now + 0.008);
    envelope.gain.exponentialRampToValueAtTime(peak * 0.38, now + 0.9);
    envelope.gain.setTargetAtTime(0.0001, now + 2.6, 1.1);
    modulator.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(tone);
    tone.connect(envelope);
    envelope.connect(panner);
    send(panner, 0.5);
    carrier.start(now);
    modulator.start(now);
    carrier.stop(now + 7);
    modulator.stop(now + 7);
    carrier.onended = () => {
      for (const node of [carrier, modulator, modGain, envelope, tone, panner]) {
        try { node.disconnect(); } catch { /* already gone */ }
      }
    };
  }

  // Piano-ish note: inharmonic partials that decay faster the higher they
  // are, a soft hammer transient, and brightness that follows velocity.
  function pianoNote(frequency, { velocity = 0.8, pan = 0, when = 0 } = {}) {
    const now = context.currentTime + when;
    const tone = context.createBiquadFilter();
    const envelope = context.createGain();
    const panner = makePanner(pan);
    tone.type = "lowpass";
    tone.frequency.value = 2000 + velocity * 2400;
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(0.085 * velocity, now + 0.006);
    envelope.gain.exponentialRampToValueAtTime(0.03 * velocity, now + 0.35);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);
    tone.connect(envelope);
    envelope.connect(panner);
    send(panner, 0.55);
    const partials = [
      { ratio: 1, gain: 1, decay: 2.8 },
      { ratio: 2.001, gain: 0.42, decay: 1.7 },
      { ratio: 3.004, gain: 0.16, decay: 0.9 },
      { ratio: 4.01, gain: 0.06, decay: 0.45 },
    ];
    for (const partial of partials) {
      const oscillator = context.createOscillator();
      const partialGain = context.createGain();
      oscillator.type = partial.ratio === 1 ? "triangle" : "sine";
      oscillator.frequency.value = frequency * partial.ratio;
      partialGain.gain.setValueAtTime(partial.gain, now);
      partialGain.gain.exponentialRampToValueAtTime(0.0001, now + partial.decay);
      oscillator.connect(partialGain);
      partialGain.connect(tone);
      oscillator.start(now);
      oscillator.stop(now + partial.decay + 0.1);
      oscillator.onended = () => {
        try { oscillator.disconnect(); partialGain.disconnect(); } catch { /* already gone */ }
      };
    }
    noiseBurst({ frequency: 1800, q: 0.6, peak: 0.012 * velocity, decay: 0.03, pan, wet: 0.2, type: "lowpass" });
    window.setTimeout(() => {
      for (const node of [tone, envelope, panner]) {
        try { node.disconnect(); } catch { /* already gone */ }
      }
    }, 3200);
  }

  if (profile === "rain") {
    // Main patter: pink noise is close to real rainfall spectrum; two
    // layers at different rates keep it from sounding static.
    noiseLayer({
      gain: 0.26, panDepth: 0.25, panRate: 0.021, pulseDepth: 0.02, pulseRate: 0.05,
      filters: [{ type: "highpass", frequency: 320 }, { type: "lowpass", frequency: 5400 }],
    });
    noiseLayer({
      gain: 0.08, panDepth: 0.5, panRate: 0.043, pulseDepth: 0.02, pulseRate: 0.13, wet: 0.12,
      filters: [{ type: "bandpass", frequency: 2100, q: 0.4 }],
    });
    // Distant body of the rain, low and slow.
    noiseLayer({
      color: "brown", gain: 0.16, pulseDepth: 0.03, pulseRate: 0.045,
      filters: [{ type: "lowpass", frequency: 460 }],
    });
    // Individual droplets landing nearby.
    repeat(() => noiseBurst({
      frequency: randomBetween(2400, 4600), q: 1.4,
      peak: randomBetween(0.008, 0.026), decay: randomBetween(0.03, 0.07), wet: 0.35,
    }), 90, 520);
    // Occasional soft plink, like a drop off a leaf or gutter.
    repeat(() => {
      const now = context.currentTime;
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      const panner = makePanner(randomBetween(-0.7, 0.7));
      const start = randomBetween(1300, 2100);
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(start, now);
      oscillator.frequency.exponentialRampToValueAtTime(start * 0.55, now + 0.09);
      envelope.gain.setValueAtTime(0.0001, now);
      envelope.gain.exponentialRampToValueAtTime(randomBetween(0.005, 0.011), now + 0.005);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      oscillator.connect(envelope);
      envelope.connect(panner);
      send(panner, 0.45);
      oscillator.start(now);
      oscillator.stop(now + 0.3);
      oscillator.onended = () => {
        for (const node of [oscillator, envelope, panner]) {
          try { node.disconnect(); } catch { /* already gone */ }
        }
      };
    }, 2600, 9000, randomBetween(1800, 5000));
    // Very distant thunder: a slow brown-noise swell, minutes apart.
    repeat(() => {
      const now = context.currentTime;
      const source = context.createBufferSource();
      source.buffer = noiseBuffer("brown");
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 130;
      const envelope = context.createGain();
      envelope.gain.setValueAtTime(0.0001, now);
      envelope.gain.exponentialRampToValueAtTime(randomBetween(0.035, 0.06), now + randomBetween(1.2, 2.2));
      envelope.gain.setTargetAtTime(0.0001, now + 2.4, 1.4);
      source.connect(filter);
      filter.connect(envelope);
      send(envelope, 0.2);
      source.start(now, Math.random() * 4);
      source.stop(now + 8);
      source.onended = () => {
        for (const node of [source, filter, envelope]) {
          try { node.disconnect(); } catch { /* already gone */ }
        }
      };
    }, 24000, 55000, randomBetween(14000, 30000));
  } else if (profile === "ocean") {
    // Swelling waves: brown body + pink foam, breathing at slightly
    // different rates and drifting across the stereo field.
    noiseLayer({
      color: "brown", gain: 0.34, pulseDepth: 0.18, pulseRate: 0.068, panDepth: 0.35, panRate: 0.031,
      filters: [{ type: "highpass", frequency: 55 }, { type: "lowpass", frequency: 680 }],
    });
    noiseLayer({
      gain: 0.09, pulseDepth: 0.055, pulseRate: 0.083, panDepth: 0.5, panRate: 0.047, wet: 0.15,
      filters: [{ type: "bandpass", frequency: 950, q: 0.45 }, { type: "lowpass", frequency: 2400 }],
    });
    // Foam hiss on top of each wave.
    noiseLayer({
      gain: 0.022, pulseDepth: 0.015, pulseRate: 0.11, panDepth: 0.6, panRate: 0.06,
      filters: [{ type: "highpass", frequency: 2600 }],
    });
  } else if (profile === "forest") {
    noiseLayer({
      gain: 0.15, pulseDepth: 0.045, pulseRate: 0.042, panDepth: 0.4, panRate: 0.026, wet: 0.1,
      filters: [{ type: "highpass", frequency: 220 }, { type: "lowpass", frequency: 2300 }],
    });
    // Leaves rustling higher up, moving around.
    noiseLayer({
      gain: 0.04, pulseDepth: 0.022, pulseRate: 0.16, panDepth: 0.65, panRate: 0.07,
      filters: [{ type: "bandpass", frequency: 3400, q: 0.5 }],
    });
    noiseLayer({
      color: "brown", gain: 0.09, pulseDepth: 0.022, pulseRate: 0.035,
      filters: [{ type: "lowpass", frequency: 340 }],
    });
    // Occasional soft bird chirps: two or three falling whistles.
    repeat(() => {
      const pan = randomBetween(-0.75, 0.75);
      const base = randomBetween(2600, 3600);
      const chirps = 2 + Math.floor(Math.random() * 2);
      for (let index = 0; index < chirps; index += 1) {
        const now = context.currentTime + index * randomBetween(0.22, 0.34);
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        const panner = makePanner(pan);
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(base * randomBetween(0.95, 1.1), now);
        oscillator.frequency.exponentialRampToValueAtTime(base * 1.25, now + 0.06);
        oscillator.frequency.exponentialRampToValueAtTime(base * 0.82, now + 0.16);
        envelope.gain.setValueAtTime(0.0001, now);
        envelope.gain.exponentialRampToValueAtTime(randomBetween(0.007, 0.013), now + 0.03);
        envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        oscillator.connect(envelope);
        envelope.connect(panner);
        send(panner, 0.55);
        oscillator.start(now);
        oscillator.stop(now + 0.25);
        oscillator.onended = () => {
          for (const node of [oscillator, envelope, panner]) {
            try { node.disconnect(); } catch { /* already gone */ }
          }
        };
      }
    }, 6000, 17000, randomBetween(3500, 9000));
  } else if (profile === "soft-keys") {
    // Slow maj7/min7 progression, strummed slightly with human timing.
    const progression = [
      [130.81, 164.81, 196.00, 246.94], // Cmaj7
      [110.00, 130.81, 164.81, 196.00], // Am7
      [87.31, 130.81, 164.81, 220.00],  // Fmaj7
      [98.00, 146.83, 196.00, 220.00],  // G add
      [110.00, 146.83, 174.61, 220.00], // Dm7-ish colour
      [87.31, 130.81, 174.61, 196.00],
    ];
    let chordIndex = 0;
    const playChord = () => {
      if (stopped || context.state === "closed") return;
      const chord = progression[chordIndex % progression.length];
      chord.forEach((frequency, index) => {
        rhodesNote(frequency, {
          velocity: (index === 0 ? 0.9 : randomBetween(0.55, 0.85)),
          pan: -0.45 + index * 0.3,
          when: index * randomBetween(0.05, 0.16),
        });
      });
      // Soft root an octave down, like a left hand resting on the key.
      rhodesNote(chord[0] / 2, { velocity: 0.55, pan: -0.15 });
      chordIndex += 1;
      timers.push(window.setTimeout(playChord, randomBetween(5200, 6400)));
    };
    playChord();
    // Barely-there air so the gaps between chords are not dead silence.
    noiseLayer({
      color: "brown", gain: 0.025, pulseDepth: 0.006, pulseRate: 0.04,
      filters: [{ type: "lowpass", frequency: 380 }],
    });
  } else if (profile === "piano") {
    const phrases = [
      [261.63, 329.63, 392.00, 523.25, 392.00, 329.63],
      [220.00, 261.63, 329.63, 440.00, 329.63, 261.63],
      [196.00, 246.94, 293.66, 392.00, 293.66, 246.94],
      [174.61, 220.00, 261.63, 349.23, 261.63, 220.00],
      [246.94, 293.66, 369.99, 493.88, 369.99, 293.66],
    ];
    let noteIndex = 0;
    const playNote = () => {
      if (stopped || context.state === "closed") return;
      const phrase = phrases[Math.floor(noteIndex / 6) % phrases.length];
      const step = noteIndex % 6;
      const frequency = phrase[step];
      const velocity = randomBetween(0.55, 0.95) * (step === 3 ? 1.05 : 1);
      const pan = Math.min(0.6, Math.max(-0.6, (Math.log2(frequency / 261.63)) * 0.45));
      pianoNote(frequency, { velocity, pan });
      // Phrase starts get a soft bass note; sometimes a harmony third joins.
      if (step === 0) pianoNote(frequency / 2, { velocity: 0.5, pan: -0.2 });
      if (Math.random() < 0.22) {
        pianoNote(frequency * 1.26, { velocity: velocity * 0.45, pan: pan + 0.15, when: randomBetween(0.02, 0.09) });
      }
      noteIndex += 1;
      // Humanized spacing: phrases breathe instead of ticking like a clock.
      const gap = step === 5 ? randomBetween(1600, 2400) : randomBetween(720, 1280);
      timers.push(window.setTimeout(playNote, gap));
    };
    playNote();
    pad([65.41, 130.81], 0.014, 0.4);
  } else if (profile === "fireplace") {
    noiseLayer({
      color: "brown", gain: 0.3, pulseDepth: 0.07, pulseRate: 0.12, panDepth: 0.2, panRate: 0.05,
      filters: [{ type: "highpass", frequency: 50 }, { type: "lowpass", frequency: 400 }],
    });
    noiseLayer({
      gain: 0.05, pulseDepth: 0.02, pulseRate: 0.21, panDepth: 0.45, panRate: 0.09, wet: 0.1,
      filters: [{ type: "bandpass", frequency: 520, q: 0.6 }],
    });
    // Faint hiss of the flames.
    noiseLayer({
      gain: 0.011, pulseDepth: 0.006, pulseRate: 0.3,
      filters: [{ type: "highpass", frequency: 3400 }],
    });
    // Stereo crackles and the occasional louder log pop.
    repeat(() => {
      const pop = Math.random() < 0.1;
      noiseBurst({
        frequency: pop ? randomBetween(300, 700) : randomBetween(800, 3800),
        q: pop ? 0.7 : 1.1,
        peak: pop ? randomBetween(0.07, 0.13) : randomBetween(0.014, 0.05),
        decay: pop ? randomBetween(0.07, 0.13) : randomBetween(0.02, 0.06),
        wet: 0.18,
      });
    }, 55, 780);
    // A second, sparser layer of tiny ticks for texture.
    repeat(() => noiseBurst({
      frequency: randomBetween(2600, 5200), q: 1.6,
      peak: randomBetween(0.005, 0.014), decay: 0.018, wet: 0.12,
    }), 140, 1100);
  } else if (profile === "wind") {
    // Gusts: band-passed pink noise whose centre frequency, level and
    // stereo position all drift at different slow rates.
    noiseLayer({
      gain: 0.22, pulseDepth: 0.09, pulseRate: 0.052, panDepth: 0.55, panRate: 0.029, wet: 0.12,
      filters: [{ type: "bandpass", frequency: 460, q: 0.5 }, { type: "lowpass", frequency: 1700 }],
      filterLfo: { index: 0, depth: 240, rate: 0.041 },
    });
    noiseLayer({
      gain: 0.06, pulseDepth: 0.03, pulseRate: 0.077, panDepth: 0.7, panRate: 0.043,
      filters: [{ type: "bandpass", frequency: 1250, q: 0.65 }],
      filterLfo: { index: 0, depth: 520, rate: 0.033 },
    });
    noiseLayer({
      color: "brown", gain: 0.08, pulseDepth: 0.028, pulseRate: 0.038,
      filters: [{ type: "lowpass", frequency: 300 }],
    });
  } else if (profile === "night") {
    noiseLayer({
      color: "brown", gain: 0.08, pulseDepth: 0.02, pulseRate: 0.037,
      filters: [{ type: "lowpass", frequency: 360 }],
    });
    // A breath of distant air so the crickets sit in a space.
    noiseLayer({
      gain: 0.02, pulseDepth: 0.01, pulseRate: 0.06, panDepth: 0.5, panRate: 0.04,
      filters: [{ type: "bandpass", frequency: 620, q: 0.5 }],
    });
    // Crickets at fixed spots in the field, each chirping at its own rate
    // and swelling in and out so none of them drones constantly.
    const crickets = [
      { frequency: 4250, pan: -0.65, chirp: 12.5 },
      { frequency: 4780, pan: 0.55, chirp: 14.2 },
      { frequency: 5320, pan: -0.2, chirp: 11.3 },
      { frequency: 3950, pan: 0.8, chirp: 13.6 },
    ];
    crickets.forEach((cricket, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const panner = makePanner(cricket.pan);
      oscillator.type = "sine";
      oscillator.frequency.value = cricket.frequency;
      gain.gain.value = 0.0038;
      oscillator.connect(gain);
      gain.connect(panner);
      send(panner, 0.3);
      oscillator.start();
      nodes.push(oscillator, gain);
      lfo(gain.gain, 0.0029, cricket.chirp);
      lfo(gain.gain, 0.0008, 0.06 + index * 0.041);
    });
    // A far-off owl, very occasionally: two soft low hoots.
    repeat(() => {
      const pan = randomBetween(-0.5, 0.5);
      [0, 0.55].forEach((offset, index) => {
        const now = context.currentTime + offset;
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        const panner = makePanner(pan);
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(index === 0 ? 392 : 349, now);
        oscillator.frequency.exponentialRampToValueAtTime(index === 0 ? 360 : 320, now + 0.32);
        envelope.gain.setValueAtTime(0.0001, now);
        envelope.gain.exponentialRampToValueAtTime(0.011, now + 0.07);
        envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
        oscillator.connect(envelope);
        envelope.connect(panner);
        send(panner, 0.65);
        oscillator.start(now);
        oscillator.stop(now + 0.45);
        oscillator.onended = () => {
          for (const node of [oscillator, envelope, panner]) {
            try { node.disconnect(); } catch { /* already gone */ }
          }
        };
      });
    }, 26000, 60000, randomBetween(18000, 34000));
  } else {
    // Unknown profile: a calm pad over low air rather than silence.
    pad([110, 146.83, 196, 220], 0.1, 0.45);
    noiseLayer({
      color: "brown", gain: 0.05, pulseDepth: 0.016, pulseRate: 0.033,
      filters: [{ type: "lowpass", frequency: 420 }],
    });
  }

  context.resume().catch(() => stop(0.05));

  function stop(fadeSeconds = 0.6) {
    if (stopped) return;
    stopped = true;
    timers.forEach((timer) => window.clearTimeout(timer));
    const fade = Math.max(0.03, Number(fadeSeconds) || 0.03);
    try {
      const now = context.currentTime;
      fadeGain.gain.cancelScheduledValues(now);
      fadeGain.gain.setValueAtTime(Math.max(0.0001, fadeGain.gain.value), now);
      fadeGain.gain.exponentialRampToValueAtTime(0.0001, now + fade);
      window.setTimeout(() => { void context.close().catch(() => undefined); }, fade * 1000 + 80);
    } catch {
      void context.close().catch(() => undefined);
    }
  }

  return {
    setVolume(value) {
      if (stopped || context.state === "closed") return;
      currentVolume = clampVolume(value);
      master.gain.setTargetAtTime(currentVolume, context.currentTime, 0.08);
    },
    // Smooth equal-power ramp to a new volume, for crossfading between
    // profiles (fade the old one to 0 while the new one fades up).
    fadeTo(value, seconds = 1) {
      if (stopped || context.state === "closed") return;
      const target = clampVolume(value);
      const duration = Math.max(0.05, Number(seconds) || 0.05);
      const now = context.currentTime;
      try {
        master.gain.cancelScheduledValues(now);
        master.gain.setValueCurveAtTime(fadeCurve(currentVolume, target), now, duration);
      } catch {
        master.gain.setTargetAtTime(target, now, duration / 3);
      }
      currentVolume = target;
    },
    stop,
  };
}
