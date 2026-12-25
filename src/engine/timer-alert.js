const COMPLETION_NOTES = [784, 988, 1174.66];

export function playTimerAlert(context) {
  if (!context || typeof context.createOscillator !== "function" || typeof context.createGain !== "function" || !context.destination) {
    return false;
  }

  const startAt = context.currentTime;
  COMPLETION_NOTES.forEach((frequency, index) => {
    const noteAt = startAt + index * 0.2;
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, noteAt);
    gain.gain.setValueAtTime(0.0001, noteAt);
    gain.gain.exponentialRampToValueAtTime(0.14, noteAt + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, noteAt + 0.58);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(noteAt);
    oscillator.stop(noteAt + 0.6);
  });

  return true;
}
