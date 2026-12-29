// A chirp and a high robot voice, for when you click a robot.
const PITCH = { discovery: 1.5, research: 1.9, qualification: 1.2, drafting: 1.7 };

export class Voice {
  constructor(speaker) { this.speaker = speaker; }

  say(agent, line) {
    if (!this.speaker.on) return;
    this.speaker.context.resume().then(() => this.chirp(PITCH[agent]));
    if (!window.speechSynthesis) return;
    speechSynthesis.cancel();
    const words = new SpeechSynthesisUtterance(line);
    Object.assign(words, { lang: 'en-US', pitch: PITCH[agent], rate: 1.12, volume: 0.9 });
    speechSynthesis.speak(words);
  }

  chirp(pitch) {
    const { context, out } = this.speaker, start = context.currentTime;
    [0, 0.09, 0.17].forEach((delay, i) => {
      const tone = context.createOscillator(), level = context.createGain();
      tone.type = 'triangle';
      tone.frequency.setValueAtTime(420 * pitch * (1 + i * 0.28), start + delay);
      level.gain.setValueAtTime(0.0001, start + delay);
      level.gain.exponentialRampToValueAtTime(0.12, start + delay + 0.015);
      level.gain.exponentialRampToValueAtTime(0.0001, start + delay + 0.08);
      tone.connect(level).connect(out);
      tone.start(start + delay);
      tone.stop(start + delay + 0.1);
    });
  }
}
