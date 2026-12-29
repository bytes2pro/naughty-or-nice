/** The chorus of a public domain sleigh song from 1857, played badly on purpose. Off until asked for. */
const TUNE = "E1 E1 E2 E1 E1 E2 E1 G1 C1.5 D.5 E4 F1 F1 F1.5 F.5 F1 E1 E1 E.5 E.5 E1 D1 D1 E1 D2 G2 E1 E1 E2 E1 E1 E2 E1 G1 C1.5 D.5 E4 F1 F1 F1.5 F.5 F1 E1 E1 E.5 E.5 G1 G1 F1 D1 C4";
const PITCH = { C: 523.25, D: 587.33, E: 659.25, F: 698.46, G: 783.99 };
const BEAT = 0.29;

let sound;
let timer;

export function stopJingle() {
  clearTimeout(timer);
  sound?.close();
  sound = undefined;
}

export function startJingle(onEnd) {
  stopJingle();
  sound = new AudioContext();
  const volume = sound.createGain();
  volume.gain.value = 0.09;
  volume.connect(sound.destination);
  let at = sound.currentTime + 0.1;
  const start = at;
  for (const note of TUNE.split(" ")) {
    const beats = Number(note.slice(1));
    // Two kazoos that don't quite agree.
    for (const wobble of [0.994, 1.007]) play(PITCH[note[0]] * wobble, at, beats * BEAT * 0.85, "square", volume);
    at += beats * BEAT;
  }
  for (let beat = start; beat < at; beat += BEAT) shake(beat, volume);
  timer = setTimeout(() => {
    stopJingle();
    onEnd();
  }, (at - start + 0.5) * 1000);
}

function play(pitch, at, long, type, out) {
  const tone = sound.createOscillator();
  const level = sound.createGain();
  tone.type = type;
  tone.frequency.setValueAtTime(pitch * 0.97, at);
  tone.frequency.linearRampToValueAtTime(pitch, at + 0.05);
  level.gain.setValueAtTime(0, at);
  level.gain.linearRampToValueAtTime(0.5, at + 0.015);
  level.gain.exponentialRampToValueAtTime(0.01, at + long);
  tone.connect(level).connect(out);
  tone.start(at);
  tone.stop(at + long + 0.02);
}

function shake(at, out) {
  const size = Math.floor(sound.sampleRate * 0.05);
  const noise = sound.createBufferSource();
  noise.buffer = sound.createBuffer(1, size, sound.sampleRate);
  noise.buffer.getChannelData(0).forEach((_, i, data) => (data[i] = (Math.random() * 2 - 1) * (1 - i / size)));
  const high = sound.createBiquadFilter();
  high.type = "highpass";
  high.frequency.value = 7000;
  noise.connect(high).connect(out);
  noise.start(at);
}
