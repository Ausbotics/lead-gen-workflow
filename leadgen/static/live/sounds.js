// What the room sounds like: each agent at work, cards moving on, and the moment work ends.
const note = (steps) => 440 * 2 ** (steps / 12); // steps from A4

function tone({ context, out }, at, pitch, { long = 0.3, loud = 0.1, type = 'sine', to = pitch } = {}) {
  const wave = context.createOscillator(), level = context.createGain();
  wave.type = type;
  wave.frequency.setValueAtTime(pitch, at);
  if (to !== pitch) wave.frequency.exponentialRampToValueAtTime(to, at + long);
  level.gain.setValueAtTime(0.0001, at);
  level.gain.exponentialRampToValueAtTime(loud, at + 0.012);
  level.gain.exponentialRampToValueAtTime(0.0001, at + long);
  wave.connect(level).connect(out);
  wave.start(at);
  wave.stop(at + long + 0.02);
}

const hiss = new WeakMap();
function noise({ context, out }, at, { from, to = from, long = 0.2, loud = 0.1, sharp = 1 }) {
  if (!hiss.has(context)) {
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate), data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    hiss.set(context, buffer);
  }
  const source = context.createBufferSource(), filter = context.createBiquadFilter(), level = context.createGain();
  source.buffer = hiss.get(context);
  filter.type = 'bandpass';
  filter.Q.value = sharp;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + long);
  level.gain.setValueAtTime(0.0001, at);
  level.gain.exponentialRampToValueAtTime(loud, at + long * 0.35);
  level.gain.exponentialRampToValueAtTime(0.0001, at + long);
  source.connect(filter).connect(level).connect(out);
  source.start(at, Math.random() * 0.4, long + 0.05);
}

const bells = (kit, at, steps, gap, loud = 0.1, long = 0.7) => steps.forEach((step, i) => {
  tone(kit, at + i * gap, note(step), { long, loud });
  tone(kit, at + i * gap, note(step + 12), { long: long * 0.5, loud: loud * 0.3 });
});

export const SOUNDS = {
  found: (kit, at) => tone(kit, at, 520, { to: 900, long: 0.12, loud: 0.12 }),
  start: (kit, at) => noise(kit, at, { from: 500, to: 2200, long: 0.28, loud: 0.12 }), // a card is picked up
  // the next agent takes over
  handover(kit, at) {
    noise(kit, at, { from: 300, to: 3200, long: 0.7, loud: 0.16 });
    bells(kit, at + 0.25, [3, 8, 12], 0.1, 0.09);
  },
  // one lead is done at this desk
  research: (kit, at) => bells(kit, at, [8, 15], 0.09, 0.09, 0.5),
  qualification(kit, at) { // stamp
    tone(kit, at, 170, { to: 60, long: 0.16, loud: 0.3 });
    noise(kit, at, { from: 900, long: 0.07, loud: 0.12 });
    bells(kit, at + 0.12, [12], 0, 0.06, 0.4);
  },
  drafting: (kit, at) => bells(kit, at, [12, 15, 20], 0.08, 0.09, 0.8),
  failed: (kit, at) => bells(kit, at, [0, -4], 0.16, 0.09, 0.5),
  approval: (kit, at) => bells(kit, at, [15, 11, 15], 0.18, 0.12, 0.8),
  // the whole run is over
  complete(kit, at) {
    bells(kit, at, [3, 7, 10, 15], 0.13, 0.12, 0.9);
    for (const step of [-9, 3, 7, 10, 15, 19]) tone(kit, at + 0.6, note(step), { long: 2.4, loud: 0.07, type: 'triangle' });
    for (let i = 0; i < 7; i++) tone(kit, at + 0.8 + i * 0.09, note(27 + [0, 4, 7, 12, 7, 12, 16][i]), { long: 0.35, loud: 0.025 });
  },
  thunder(kit, at) {
    noise(kit, at, { from: 160, to: 55, long: 2.6, loud: 0.9, sharp: 0.6 });
    noise(kit, at + 0.35, { from: 110, to: 50, long: 2.2, loud: 0.6, sharp: 0.6 });
  },
  meow(kit, at) {
    tone(kit, at, 560, { to: 830, long: 0.2, loud: 0.09, type: 'triangle' });
    tone(kit, at + 0.13, 830, { to: 430, long: 0.42, loud: 0.12, type: 'triangle' });
    tone(kit, at + 0.13, 1660, { to: 860, long: 0.36, loud: 0.03 });
  },
  purr(kit, at) { for (let i = 0; i < 38; i++) noise(kit, at + i * 0.042, { from: i % 24 < 13 ? 150 : 210, long: 0.04, loud: 0.5, sharp: 1.2 }); },
  stopped: (kit, at) => bells(kit, at, [7, 3, -2], 0.2, 0.1, 0.9),
};

// While an agent works you hear its tools over a quiet tune in its own register.
const typing = (kit, at, keys) => { for (let i = 0; i < keys; i++) noise(kit, at + i * 0.085 + Math.random() * 0.03, { from: 2300 + Math.random() * 900, long: 0.03, loud: 0.09, sharp: 2 }); };
const pageTurn = (kit, at) => noise(kit, at, { from: 1200, to: 4200, long: 0.32, loud: 0.09, sharp: 0.7 });
const AT_WORK = {
  discovery: { tune: [3, null, 10, null, 8, null, 15, null], tool: (kit, at) => { tone(kit, at, 1250, { long: 0.22, loud: 0.05 }); tone(kit, at + 0.24, 1250, { long: 0.2, loud: 0.02 }); } }, // sonar
  research: { tune: [-9, 3, 7, 10, 12, 10, 7, 3], tool: (kit, at, bar) => (bar % 2 ? typing(kit, at, 6) : pageTurn(kit, at)) },
  qualification: { tune: [0, null, 7, 3, null, 10, 7, null], tool: (kit, at) => [0, 0.5].forEach((later) => tone(kit, at + later, 900, { long: 0.04, loud: 0.05, type: 'square' })) }, // tick
  drafting: { tune: [8, 12, null, 15, 12, null, 8, null], tool: (kit, at) => [0, 0.17, 0.3, 0.52].forEach((later, i) => noise(kit, at + later, { from: 3000 + i * 300, to: 4200, long: 0.12, loud: 0.05, sharp: 1.5 })) }, // pencil
};
const BEAT = 0.3;

export function playWork(kit, at, agent, beat) {
  const { tune, tool } = AT_WORK[agent], step = tune[beat % tune.length];
  if (step != null) tone(kit, at, note(step), { long: 0.55, loud: 0.035, type: 'triangle' });
  if (beat % 8 === 0) tone(kit, at, note(tune[0] - 12), { long: 2.2, loud: 0.03 });
  if (beat % 8 === 4) tool(kit, at, Math.floor(beat / 8));
}

export class Sounds {
  constructor(speaker) {
    Object.assign(this, { speaker, agent: null, beat: 0, last: null });
    setInterval(() => this.tick(), BEAT * 1000);
  }

  // Rain can be heard for as long as it falls.
  weather(kind) {
    const { context, out } = this.speaker;
    if (!this.rain) {
      if (kind !== 'rain') return;
      const buffer = context.createBuffer(1, context.sampleRate * 5, context.sampleRate), data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (Math.random() < 0.004 ? 1 : 0.35);
      const source = context.createBufferSource(), soft = context.createBiquadFilter();
      Object.assign(source, { buffer, loop: true });
      soft.type = 'lowpass';
      soft.frequency.value = 1500;
      this.rain = context.createGain();
      this.rain.gain.value = 0;
      source.connect(soft).connect(this.rain).connect(out);
      source.start();
    }
    this.rain.gain.setTargetAtTime(kind === 'rain' ? 0.07 : 0, context.currentTime, 1.2);
  }

  play(name) {
    if (this.speaker.ready) SOUNDS[name](this.speaker, this.speaker.context.currentTime + 0.02);
  }

  step(step) {
    if (step.state === 'started') this.play(this.last && step.agent !== this.last ? 'handover' : 'start');
    else if (step.state === 'finished') { if (step.agent in SOUNDS) this.play(step.agent); }
    else this.play(step.state);
    this.last = step.agent;
  }

  // The agent whose work you hear, or null for silence.
  working(agent) {
    if (agent !== this.agent) this.beat = 0;
    this.agent = agent;
  }

  end(status) {
    this.working(null);
    this.last = null;
    this.play(status === 'complete' ? 'complete' : status === 'needs_approval' ? 'approval' : 'stopped');
  }

  tick() {
    if (!this.agent || !this.speaker.ready || document.hidden) return;
    playWork(this.speaker, this.speaker.context.currentTime + 0.02, this.agent, this.beat++);
  }
}
