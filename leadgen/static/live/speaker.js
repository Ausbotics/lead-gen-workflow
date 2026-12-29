// The sound switch and the output that every sound goes through. No recordings: all sound is made in the browser.
export class Speaker {
  constructor(button) {
    this.button = button;
    this.on = localStorage.getItem('agent-sound') !== 'off';
    this.context = new AudioContext();
    this.out = output(this.context);
    this.context.addEventListener('statechange', () => this.label());
    // Browsers keep a page silent until you click or press a key on it.
    for (const event of ['pointerdown', 'keydown']) document.addEventListener(event, () => { if (this.on) this.context.resume(); });
    button.addEventListener('click', () => {
      this.on = !(this.on && this.heard);
      localStorage.setItem('agent-sound', this.on ? 'on' : 'off');
      if (this.on) this.context.resume();
      else { this.context.suspend(); window.speechSynthesis?.cancel(); }
      this.label();
    });
    // Reads the state before this click's own resume() above could change it.
    button.addEventListener('pointerdown', () => { this.heard = this.ready; }, true);
    button.addEventListener('keydown', () => { this.heard = this.ready; }, true);
    this.label();
  }

  get ready() { return this.on && this.context.state === 'running'; }

  label() {
    this.button.textContent = this.ready ? 'Sound on' : this.on ? 'Click to hear sound' : 'Sound off';
    this.button.setAttribute('aria-pressed', String(this.ready));
  }
}

// A little room echo, and a limiter so that many sounds at once stay gentle.
export function output(context) {
  const mix = context.createGain(), echo = context.createConvolver(), wet = context.createGain(), limit = context.createDynamicsCompressor();
  const size = Math.floor(context.sampleRate * 1.1), tail = context.createBuffer(2, size, context.sampleRate);
  for (let side = 0; side < 2; side++) {
    const data = tail.getChannelData(side);
    for (let i = 0; i < size; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / size) ** 3.2;
  }
  echo.buffer = tail;
  wet.gain.value = 0.22;
  mix.connect(limit);
  mix.connect(echo).connect(wet).connect(limit);
  limit.connect(context.destination);
  return mix;
}
