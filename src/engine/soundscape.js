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

function createNoiseBuffer(context, color = "white") {
  const length = context.sampleRate * 4;
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let brown = 0;
  for (let index = 0; index < length; index += 1) {
    const white = Math.random() * 2 - 1;
    brown = (brown + 0.018 * white) / 1.018;
    data[index] = color === "brown" ? brown * 3.2 : white * 0.7;
  }
  return buffer;
}

function addNoiseLayer(context, destination, options = {}) {
  const source = context.createBufferSource();
  source.buffer = createNoiseBuffer(context, options.color || "white");
  source.loop = true;

  let previous = source;
  const filters = [];
  for (const definition of options.filters || []) {
    const filter = context.createBiquadFilter();
    filter.type = definition.type;
    filter.frequency.value = definition.frequency;
    if (definition.q) filter.Q.value = definition.q;
    previous.connect(filter);
    previous = filter;
    filters.push(filter);
  }

  const layerGain = context.createGain();
  layerGain.gain.value = options.gain ?? 0.3;
  previous.connect(layerGain);
  layerGain.connect(destination);
  source.start();
  return { source, layerGain, filters };
}

function addSlowPulse(context, gain, depth, speed, nodes) {
  const oscillator = context.createOscillator();
  const modulation = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = speed;
  modulation.gain.value = depth;
  oscillator.connect(modulation);
  modulation.connect(gain.gain);
  oscillator.start();
  nodes.push(oscillator, modulation);
}

// Slow sine LFO onto any AudioParam (e.g. a filter frequency), centred on
// the param's current value with the given +/- depth.
function addSlowLfo(context, param, depth, speed, nodes) {
  const oscillator = context.createOscillator();
  const modulation = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = speed;
  modulation.gain.value = depth;
  oscillator.connect(modulation);
  modulation.connect(param);
  oscillator.start();
  nodes.push(oscillator, modulation);
}

function addPad(context, destination, frequencies, level, nodes) {
  frequencies.forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = index === 0 ? "sine" : "triangle";
    oscillator.frequency.value = frequency;
    oscillator.detune.value = index % 2 === 0 ? -3 : 3;
    gain.gain.value = level / frequencies.length;
    oscillator.connect(gain);
    gain.connect(destination);
    oscillator.start();
    nodes.push(oscillator, gain);
  });
}

export function createSoundscape(profile, initialVolume = 0.28) {
  const AudioContextClass = window.AudioContext;
  if (!AudioContextClass) throw new Error("Audio playback is not supported by this WebView.");

  const context = new AudioContextClass();
  const master = context.createGain();
  const compressor = context.createDynamicsCompressor();
  const nodes = [];
  const timers = [];
  let stopped = false;

  master.gain.value = clampVolume(initialVolume);
  compressor.threshold.value = -24;
  compressor.knee.value = 18;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.02;
  compressor.release.value = 0.35;
  master.connect(compressor);
  compressor.connect(context.destination);

  if (profile === "rain") {
    addNoiseLayer(context, master, {
      gain: 0.22,
      filters: [
        { type: "highpass", frequency: 150 },
        { type: "lowpass", frequency: 2600 },
      ],
    });
    const distant = addNoiseLayer(context, master, {
      color: "brown",
      gain: 0.12,
      filters: [{ type: "lowpass", frequency: 520 }],
    });
    addSlowPulse(context, distant.layerGain, 0.025, 0.08, nodes);
  } else if (profile === "ocean") {
    const waves = addNoiseLayer(context, master, {
      color: "brown",
      gain: 0.25,
      filters: [
        { type: "highpass", frequency: 65 },
        { type: "lowpass", frequency: 720 },
      ],
    });
    addSlowPulse(context, waves.layerGain, 0.12, 0.075, nodes);
    const surf = addNoiseLayer(context, master, {
      gain: 0.07,
      filters: [
        { type: "bandpass", frequency: 1150, q: 0.45 },
        { type: "lowpass", frequency: 2200 },
      ],
    });
    addSlowPulse(context, surf.layerGain, 0.035, 0.11, nodes);
  } else if (profile === "forest") {
    const leaves = addNoiseLayer(context, master, {
      color: "brown",
      gain: 0.16,
      filters: [
        { type: "highpass", frequency: 180 },
        { type: "lowpass", frequency: 1850 },
      ],
    });
    addSlowPulse(context, leaves.layerGain, 0.035, 0.045, nodes);
    const air = addNoiseLayer(context, master, {
      gain: 0.035,
      filters: [{ type: "lowpass", frequency: 4800 }],
    });
    addSlowPulse(context, air.layerGain, 0.018, 0.17, nodes);
  } else if (profile === "soft-keys") {
    const progression = [
      [130.81, 164.81, 196, 261.63],
      [110, 130.81, 164.81, 220],
      [87.31, 130.81, 174.61, 220],
      [98, 146.83, 196, 246.94],
    ];
    let chordIndex = 0;
    const playChord = () => {
      if (stopped || context.state === "closed") return;
      const now = context.currentTime;
      progression[chordIndex % progression.length].forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        oscillator.type = index === 0 ? "sine" : "triangle";
        oscillator.frequency.setValueAtTime(frequency, now);
        oscillator.detune.value = index === 3 ? 2 : -1;
        envelope.gain.setValueAtTime(0.0001, now);
        envelope.gain.exponentialRampToValueAtTime(index === 0 ? 0.035 : 0.019, now + 1.35);
        envelope.gain.setTargetAtTime(0.0001, now + 2.3, 1.25);
        oscillator.connect(envelope);
        envelope.connect(master);
        oscillator.start(now);
        oscillator.stop(now + 7);
        nodes.push(oscillator, envelope);
      });
      chordIndex += 1;
      timers.push(window.setTimeout(playChord, 5200));
    };
    playChord();
    addPad(context, master, [65.41, 98, 130.81], 0.035, nodes);
  } else if (profile === "piano") {
    const phrases = [
      [261.63, 329.63, 392.00, 523.25, 392.00, 329.63],
      [220.00, 261.63, 329.63, 440.00, 329.63, 261.63],
      [196.00, 246.94, 293.66, 392.00, 293.66, 246.94],
      [174.61, 220.00, 261.63, 349.23, 261.63, 220.00],
    ];
    let noteIndex = 0;
    const playNote = () => {
      if (stopped || context.state === "closed") return;
      const frequency = phrases[Math.floor(noteIndex / 6) % phrases.length][noteIndex % 6];
      const now = context.currentTime;
      const body = context.createOscillator();
      const overtone = context.createOscillator();
      const envelope = context.createGain();
      const tone = context.createBiquadFilter();
      body.type = "triangle";
      body.frequency.setValueAtTime(frequency, now);
      overtone.type = "sine";
      overtone.frequency.setValueAtTime(frequency * 2.01, now);
      tone.type = "lowpass";
      tone.frequency.value = 3600;
      envelope.gain.setValueAtTime(0.0001, now);
      envelope.gain.exponentialRampToValueAtTime(0.075, now + 0.012);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + 2.1);
      body.connect(tone);
      overtone.connect(tone);
      tone.connect(envelope);
      envelope.connect(master);
      body.start(now);
      overtone.start(now);
      body.stop(now + 2.2);
      overtone.stop(now + 2.2);
      nodes.push(body, overtone, envelope, tone);
      noteIndex += 1;
      timers.push(window.setTimeout(playNote, 680));
    };
    playNote();
    addPad(context, master, [65.41, 130.81, 196.00], 0.018, nodes);
  } else if (profile === "fireplace") {
    // Low brown-noise rumble for the fire body...
    const fire = addNoiseLayer(context, master, {
      color: "brown",
      gain: 0.3,
      filters: [
        { type: "highpass", frequency: 55 },
        { type: "lowpass", frequency: 420 },
      ],
    });
    addSlowPulse(context, fire.layerGain, 0.05, 0.13, nodes);
    // ...plus short, randomly timed noise crackles and the odd louder pop.
    const crackle = () => {
      if (stopped || context.state === "closed") return;
      const now = context.currentTime;
      const pop = Math.random() < 0.12;
      const source = context.createBufferSource();
      source.buffer = createNoiseBuffer(context, "white");
      const band = context.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = 900 + Math.random() * 2600;
      band.Q.value = 0.9;
      const envelope = context.createGain();
      const peak = pop ? 0.16 + Math.random() * 0.1 : 0.025 + Math.random() * 0.05;
      const decay = pop ? 0.09 : 0.03 + Math.random() * 0.04;
      envelope.gain.setValueAtTime(0.0001, now);
      envelope.gain.exponentialRampToValueAtTime(peak, now + 0.004);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      source.connect(band);
      band.connect(envelope);
      envelope.connect(master);
      source.start(now, Math.random() * 2);
      source.stop(now + decay + 0.05);
      source.onended = () => { source.disconnect(); band.disconnect(); envelope.disconnect(); };
      timers.push(window.setTimeout(crackle, 60 + Math.random() * 850));
    };
    crackle();
  } else if (profile === "wind") {
    // Band-passed noise whose centre frequency and level drift slowly,
    // like gusts moving past.
    const gusts = addNoiseLayer(context, master, {
      gain: 0.16,
      filters: [
        { type: "bandpass", frequency: 480, q: 0.55 },
        { type: "lowpass", frequency: 1600 },
      ],
    });
    addSlowLfo(context, gusts.filters[0].frequency, 260, 0.045, nodes);
    addSlowPulse(context, gusts.layerGain, 0.07, 0.06, nodes);
    const highAir = addNoiseLayer(context, master, {
      gain: 0.03,
      filters: [{ type: "bandpass", frequency: 1400, q: 0.7 }],
    });
    addSlowLfo(context, highAir.filters[0].frequency, 500, 0.03, nodes);
    addSlowPulse(context, highAir.layerGain, 0.016, 0.09, nodes);
  } else if (profile === "night") {
    // Very quiet brown-noise stillness...
    const stillness = addNoiseLayer(context, master, {
      color: "brown",
      gain: 0.07,
      filters: [{ type: "lowpass", frequency: 380 }],
    });
    addSlowPulse(context, stillness.layerGain, 0.014, 0.04, nodes);
    // ...with soft high sine crickets, each pulsed by its own fast LFO and
    // slowly swelling in and out so they do not sit at one constant level.
    [4200, 4750, 5300].forEach((frequency, index) => {
      const cricket = context.createOscillator();
      const gain = context.createGain();
      cricket.type = "sine";
      cricket.frequency.value = frequency;
      gain.gain.value = 0.0045;
      cricket.connect(gain);
      gain.connect(master);
      cricket.start();
      nodes.push(cricket, gain);
      // Chirp pulsing (~11-15 Hz) and a slow swell at a different rate
      // per cricket; depths stay within the base gain so it never inverts.
      addSlowLfo(context, gain.gain, 0.0032, 11 + index * 2.1, nodes);
      addSlowLfo(context, gain.gain, 0.0012, 0.07 + index * 0.045, nodes);
    });
  } else {
    addPad(context, master, [110, 146.83, 196, 220], 0.12, nodes);
    const lowAir = addNoiseLayer(context, master, {
      color: "brown",
      gain: 0.055,
      filters: [{ type: "lowpass", frequency: 420 }],
    });
    addSlowPulse(context, lowAir.layerGain, 0.018, 0.035, nodes);
  }

  context.resume().catch(() => stop());

  function stop() {
    if (stopped) return;
    stopped = true;
    timers.forEach(timer => window.clearTimeout(timer));
    try {
      master.gain.setTargetAtTime(0.0001, context.currentTime, 0.08);
      window.setTimeout(() => { void context.close().catch(() => undefined); }, 350);
    } catch {
      void context.close().catch(() => undefined);
    }
  }

  return {
    setVolume(value) {
      if (stopped || context.state === "closed") return;
      master.gain.setTargetAtTime(clampVolume(value), context.currentTime, 0.08);
    },
    stop,
  };
}
