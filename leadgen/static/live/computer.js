// The computer on each desk. The screen shows on both sides, so you can watch what the agent has open.
import * as THREE from 'three';
import { add, box, glow, gloss, matte, metal, picture, rod } from './shapes.js';

const WIDE = 384, TALL = 232;
const fill = (pen, color, ...area) => { pen.fillStyle = color; pen.fillRect(...area); };

function frame(pen, title) {
  fill(pen, '#FAFAFA', 0, 0, WIDE, TALL);
  fill(pen, '#262626', 0, 0, WIDE, 34);
  pen.fillStyle = '#FFFFFF';
  pen.font = "600 19px Manrope, sans-serif";
  pen.fillText(title, 14, 24);
  ['#F2C75C', '#6FCBA4', '#E58B6B'].forEach((color, i) => { pen.fillStyle = color; pen.beginPath(); pen.arc(WIDE - 18 - i * 19, 17, 6, 0, 7); pen.fill(); });
}

const SCREENS = {
  discovery(pen, t) { // results of a search, looked through one by one
    frame(pen, 'Search');
    const at = Math.floor(t * 1.6) % 5;
    for (let i = 0; i < 5; i++) {
      const y = 45 + i * 37;
      fill(pen, i === at ? '#DCEBFE' : '#FFFFFF', 12, y, WIDE - 24, 31);
      fill(pen, i <= at ? '#60A5FA' : '#D4D4D4', 20, y + 7, 17, 17);
      fill(pen, '#525252', 48, y + 7, 120 + (i * 47) % 90, 7);
      fill(pen, '#D4D4D4', 48, y + 19, 190 + (i * 31) % 80, 5);
    }
  },
  research(pen, t) { // a page scrolls by, and lines worth keeping are marked
    frame(pen, 'Reading source');
    pen.save();
    pen.beginPath();
    pen.rect(0, 34, WIDE, TALL - 34);
    pen.clip();
    const scroll = (t * 26) % 252;
    for (let i = 0; i < 20; i++) {
      const y = 48 + i * 21 - scroll, line = i % 12;
      if (line === 0) fill(pen, '#262626', 20, y, 190, 12);
      else {
        if (line === 4 || line === 9) fill(pen, '#FFE58A', 16, y - 4, 60 + 200 * Math.min(1, Math.max(0, (170 - y) / 70)), 17);
        fill(pen, '#A3A3A3', 20, y, 210 + (line * 53) % 120, 7);
      }
    }
    pen.restore();
    fill(pen, '#60A5FA', WIDE - 9, 40 + scroll * 0.55, 5, 46);
  },
  qualification(pen, t) { // checks fill in, and the score climbs
    frame(pen, 'Fit check');
    const part = (t * 0.45) % 1.25;
    for (let i = 0; i < 5; i++) {
      const y = 50 + i * 26, done = part > (i + 1) / 6;
      fill(pen, done ? '#2E9B77' : '#E5E5E5', 20, y, 17, 17);
      if (done) {
        pen.strokeStyle = '#FFFFFF';
        pen.lineWidth = 3;
        pen.beginPath();
        pen.moveTo(24, y + 9);
        pen.lineTo(28, y + 13);
        pen.lineTo(34, y + 5);
        pen.stroke();
      }
      fill(pen, '#A3A3A3', 50, y + 5, 130 + (i * 61) % 120, 7);
    }
    fill(pen, '#E5E5E5', 20, 194, WIDE - 40, 20);
    fill(pen, '#60A5FA', 20, 194, (WIDE - 40) * Math.min(1, part), 20);
  },
  drafting(pen, t) { // an email types itself
    frame(pen, 'New draft');
    fill(pen, '#525252', 20, 48, 150, 8);
    fill(pen, '#E5E5E5', 20, 66, WIDE - 40, 2);
    let left = (t * 210) % 2100;
    for (let i = 0; i < 6; i++) {
      const full = [110, 330, 300, 336, 210, 130][i], long = Math.min(full, left), y = 82 + i * 23;
      if (long > 0) fill(pen, '#525252', 20, y, long, 8);
      if (left > 0 && left <= full) fill(pen, '#60A5FA', 23 + long, y - 5, 3, 18);
      left -= full;
    }
  },
};

function resting(pen, t) { // soft waves while there is no work
  const fade = pen.createLinearGradient(0, 0, WIDE, TALL);
  fade.addColorStop(0, '#3F8AE6');
  fade.addColorStop(1, '#B9D7FC');
  pen.fillStyle = fade;
  pen.fillRect(0, 0, WIDE, TALL);
  for (let i = 0; i < 3; i++) {
    pen.fillStyle = 'rgba(255,255,255,' + (0.16 + i * 0.09) + ')';
    pen.beginPath();
    pen.moveTo(0, TALL);
    for (let x = 0; x <= WIDE; x += 16) pen.lineTo(x, 125 + i * 32 + Math.sin(x * 0.014 + t * 0.5 + i * 1.7) * 19);
    pen.lineTo(WIDE, TALL);
    pen.fill();
  }
}

export class Computer {
  constructor(parent, agent, x, y, z) {
    const set = new THREE.Group(), shell = gloss('#F5F5F5'), steel = metal('#B5B5B5'), keys = matte('#FFFFFF');
    this.agent = agent;
    this.drawn = -1;
    this.screen = picture(WIDE, TALL, (pen, w, h, t, busy) => (busy ? SCREENS[agent] : resting)(pen, t));
    const monitor = new THREE.Group(), lit = this.lit = new THREE.MeshBasicMaterial({ map: this.screen.texture, toneMapped: false });
    add(monitor, box(1.16, 0.74, 0.07, 0.03), gloss('#262626'));
    for (const side of [1, -1]) {
      const pane = add(monitor, new THREE.PlaneGeometry(1.07, 0.647), lit, 0, 0, side * 0.038);
      pane.rotation.y = side > 0 ? 0 : Math.PI;
      pane.castShadow = pane.receiveShadow = false;
    }
    add(monitor, box(0.09, 0.3, 0.05, 0.02), steel, 0, -0.48, 0);
    add(monitor, box(0.46, 0.03, 0.27, 0.012), steel, 0, -0.62, 0);
    monitor.position.set(-0.68, 0.64, 0.2);
    monitor.rotation.y = 0.14;
    set.add(monitor);

    const board = new THREE.Group(); // keyboard, on the robot's side
    add(board, box(0.74, 0.035, 0.26, 0.012), shell, 0, 0.02, 0);
    for (let row = 0; row < 3; row++) for (let i = 0; i < 9; i++) add(board, new THREE.BoxGeometry(0.06, 0.016, 0.055), keys, -0.3 + i * 0.075, 0.044, -0.075 + row * 0.072).castShadow = false;
    board.position.set(0.1, 0, -0.06);
    set.add(board);
    add(set, box(0.1, 0.045, 0.15, 0.022), shell, 0.62, 0.025, -0.06);

    const mug = gloss('#3E8FF5');
    add(set, rod(0.075, 0.16, 0.065), mug, 0.72, 0.08, 0.42);
    add(set, new THREE.TorusGeometry(0.05, 0.014, 8, 20), mug, 0.81, 0.085, 0.42);
    // the computer itself stands on the floor beside the desk
    add(set, box(0.26, 0.72, 0.62, 0.04), gloss('#262626'), 1.5, -0.68, 0.18);
    this.power = add(set, box(0.15, 0.03, 0.012, 0.005), glow('#7DB6FB', 1), 1.5, -0.42, 0.495);
    for (let i = 0; i < 4; i++) add(set, box(0.16, 0.018, 0.012, 0.004), steel, 1.5, -0.56 - i * 0.06, 0.492);
    set.position.set(x, y, z);
    parent.add(set);
  }

  update(energy, t) {
    const busy = energy > 0.2, slot = Math.floor(t * (busy ? 12 : 4));
    this.power.material.emissiveIntensity = busy ? 1.4 + Math.sin(t * 9) * 0.7 : 0.6;
    if (slot === this.drawn && busy === this.busy) return;
    this.drawn = slot;
    this.busy = busy;
    this.screen.redraw(t, busy);
  }
}
