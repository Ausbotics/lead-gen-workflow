// The desks, and the trays that hold the lead cards.
import * as THREE from 'three';
import { Computer } from './computer.js';
import { add, shade, ball, box, gloss, glow, matte, picture, pill, rod } from './shapes.js';

const WOOD = matte('#D0A574', { roughness: 0.45 });
const INK = matte('#77797D', { roughness: 0.55 });

export class Desk {
  constructor(scene, agent, x) {
    add(scene, box(2.65, 0.1, 1.15, 0.045), WOOD, x, 1.0, 0.25);
    add(scene, box(2.4, 0.86, 0.06, 0.02), INK, x, 0.52, 0.66); // front panel
    for (const side of [-1.18, 1.18]) add(scene, box(0.08, 0.94, 1.0, 0.03), INK, x + side, 0.48, 0.25);

    this.computer = new Computer(scene, agent, x, 1.05, 0.12);
    shade(scene, x, 0.3, 3.5, 2.0);
    shade(scene, x, 2.3, 3.1, 1.9);

    const lamp = new THREE.Group();
    add(lamp, rod(0.13, 0.04), INK, 0, 0.02, 0);
    add(lamp, pill(0.02, 0.5), INK, 0.05, 0.3, 0).rotation.z = -0.2;
    add(lamp, rod(0.06, 0.17, 0.15), gloss('#3E8FF5'), 0, 0.62, 0).rotation.z = -0.5;
    this.bulb = add(lamp, ball(0.075), glow('#FFE2A6', 0), -0.05, 0.54, 0);
    this.light = new THREE.PointLight('#FFD48A', 0, 3.2, 1.6);
    this.light.position.set(-0.2, 0.45, 0.15);
    lamp.add(this.light);
    lamp.position.set(x + 1.08, 1.05, 0.0);
    scene.add(lamp);

    this.plate = picture(768, 150, (pen, w, h, name) => {
      pen.fillStyle = '#FFFFFF';
      pen.beginPath();
      pen.roundRect(4, 4, w - 8, h - 8, 26);
      pen.fill();
      pen.fillStyle = '#171717';
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      let size = 98;
      do pen.font = '600 ' + size + "px Manrope, sans-serif"; while (pen.measureText(name).width > w - 70 && (size -= 4) > 30);
      pen.fillText(name, w / 2, h / 2 + 5);
    });
    const plate = add(scene, new THREE.PlaneGeometry(2.05, 0.4), new THREE.MeshStandardMaterial({ map: this.plate.texture, transparent: true, roughness: 0.5 }), x, 0.6, 0.7);
    plate.castShadow = false;

    crate(scene, x, 0, 2.25, 2.7, 1.45, '#D4D4D4'); // cards waiting for this agent
  }

  label(name) { this.plate.redraw(name); }

  update(energy, t, evening) { // the lamp is on for work, and in the evening
    const on = Math.max(energy, evening * 0.75);
    this.light.intensity = on * (3.2 + evening * 3);
    this.bulb.material.emissiveIntensity = on * 2.6;
    this.computer.update(energy, t);
  }
}

// An open box. Returns its base, so that a tray can be lit when you point at it.
export function crate(parent, x, y, z, w, d, color) {
  const paint = gloss(color, { roughness: 0.45, clearcoat: 0.3 });
  const base = add(parent, box(w, 0.08, d, 0.03), paint, x, y + 0.05, z);
  for (const side of [-1, 1]) {
    add(parent, box(0.07, 0.24, d, 0.03), paint, x + side * (w / 2 - 0.035), y + 0.14, z);
    add(parent, box(w, side > 0 ? 0.17 : 0.3, 0.07, 0.03), paint, x, y + (side > 0 ? 0.1 : 0.17), z + side * (d / 2 - 0.035));
  }
  return base;
}

export class ResultTray {
  constructor(scene, status, color, x, y, z) {
    this.group = new THREE.Group();
    this.group.userData.pick = { kind: 'tray', id: status };
    scene.add(this.group);
    if (y > 0) add(this.group, box(1.9, y, 1.3, 0.04), INK, x, y / 2, z);
    this.base = crate(this.group, x, y, z, 2.0, 1.32, color);
    this.base.material.emissive = new THREE.Color(color);
    this.base.material.emissiveIntensity = 0;
  }

  set hover(on) { this.base.material.emissiveIntensity = on ? 0.55 : 0; }
}
