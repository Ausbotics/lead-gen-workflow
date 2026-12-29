// The time of day and the weather outside. It holds one set of values and moves them slowly towards the chosen ones.
import * as THREE from 'three';

export const TIMES = {
  morning: { high: '#7FB2EA', middle: '#D3E4F2', low: '#FFDDB8', tint: '#FFF1E4', sun: '#FFE4C0', sunlight: 2.6, rim: '#FFD3A0', rimlight: 2.0, fill: 0.3, sunX: -3.4, sunY: 2.95, night: 0, lamps: 0.12 },
  day: { high: '#3F8CE4', middle: '#86BFF3', low: '#D9EEFB', tint: '#FFFFFF', sun: '#FFF3DE', sunlight: 2.9, rim: '#FFFFFF', rimlight: 1.5, fill: 0.3, sunX: 1.2, sunY: 4.0, night: 0, lamps: 0 },
  evening: { high: '#5B5CA6', middle: '#EE8E68', low: '#FFC983', tint: '#D9998A', sun: '#FFAE6E', sunlight: 2.2, rim: '#FF8F55', rimlight: 3.0, fill: 0.2, sunX: 2.3, sunY: 2.85, night: 0.12, lamps: 0.6 },
  night: { high: '#0F1A46', middle: '#1B2B66', low: '#35467F', tint: '#38437F', sun: '#7C9BE8', sunlight: 0.75, rim: '#7FA9EE', rimlight: 1.5, fill: 0.13, sunX: 2.3, sunY: 0.6, night: 1, lamps: 1 },
};
export const WEATHERS = {
  clear: { gray: 0, clouds: 0.75, rain: 0, snow: 0 },
  cloudy: { gray: 0.5, clouds: 1, rain: 0, snow: 0 },
  rain: { gray: 0.8, clouds: 1, rain: 1, snow: 0 },
  snow: { gray: 0.55, clouds: 1, rain: 0, snow: 1 },
};
const SPELL = 75; // seconds before the weather changes by itself

export function timeNow(hour = new Date().getHours()) {
  return hour < 6 || hour >= 20 ? 'night' : hour < 10 ? 'morning' : hour < 17 ? 'day' : 'evening';
}

const read = (preset) => Object.fromEntries(Object.entries(preset).map(([key, value]) => [key, typeof value === 'string' ? new THREE.Color(value) : value]));

export class Atmosphere {
  constructor() {
    Object.assign(this, { time: 'auto', weather: 'auto', spell: 0, flash: 0, storm: 12, onweather: () => {}, onthunder: () => {} });
    this.sky = 'clear';
    this.now = { ...read(TIMES[timeNow()]), ...WEATHERS.clear };
  }

  // 'auto' follows your clock, and lets the weather change by itself.
  choose(time, weather) {
    Object.assign(this, { time, weather, spell: 0 });
    this.turn(weather === 'auto' ? this.sky : weather);
  }

  turn(sky) {
    this.sky = sky;
    this.onweather(sky);
  }

  update(dt, still) {
    this.spell += dt;
    if (this.weather === 'auto' && !still && this.spell > SPELL) {
      this.spell = 0;
      const others = ['clear', 'clear', 'cloudy', 'rain', 'snow'].filter((sky) => sky !== this.sky);
      this.turn(others[Math.floor(Math.random() * others.length)]);
    }
    const goal = { ...read(TIMES[this.time === 'auto' ? timeNow() : this.time]), ...WEATHERS[this.sky] };
    const part = still ? 1 : 1 - Math.exp(-dt * 1.3);
    for (const [key, value] of Object.entries(goal)) {
      if (value.isColor) this.now[key].lerp(value, part);
      else this.now[key] += (value - this.now[key]) * part;
    }
    this.lightning(dt, still);
    return this.now;
  }

  // One soft flash now and then in the rain, never a flicker.
  lightning(dt, still) {
    this.flash = Math.max(0, this.flash - dt * 1.4);
    if (still || this.sky !== 'rain') return;
    this.storm -= dt;
    if (this.storm > 0) return;
    this.storm = 16 + Math.random() * 18;
    this.flash = 1;
    this.onthunder();
  }
}
