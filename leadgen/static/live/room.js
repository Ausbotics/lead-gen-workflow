// The room around the desks: walls, the view outside, decoration, and the small things that move.
import * as THREE from 'three';
import { lamps } from './lighting.js';
import { add, ball, box, gloss, glow, matte, metal, picture, rod, shade } from './shapes.js';

const BACK = -4.25, LEFT = -9.9, RIGHT = 10.3, FRONT = 14, TALL = 9;
const WINDOW = { left: -4.9, right: 3.7, bottom: 2.3, top: 5.35 };
const CREAM = matte('#F2F1EF'), OAK = matte('#A9794B', { roughness: 0.6 }), WALL = matte('#94969A', { roughness: 0.95 });
const BRASS = metal('#D2A550'), INK = matte('#262626', { roughness: 0.5 }), LEAF = matte('#2F8262', { roughness: 0.6 });

// A repeatable stand-in for chance, so that the room looks the same on every visit.
function dice(seed) {
  return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
}

const unlit = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, toneMapped: false, ...extra });

function flat(parent, geometry, material, x, y, z) {
  const mesh = add(parent, geometry, material, x, y, z);
  mesh.castShadow = mesh.receiveShadow = false;
  return mesh;
}

export class Surroundings {
  constructor(scene) {
    this.moving = []; // functions called on every frame with the time in seconds
    this.scene = scene;
    this.evening = 0; // how far the lamps are on
    this.air = null; // set on every update
    this.outside = []; // materials that darken with the day: [material, colour by day]
    this.floor();
    this.walls();
    this.view();
    this.window();
    this.shelf(-7.1);
    this.corner();
    this.gallery();
    this.lights();
    this.sunlight();
    this.dust();
    this.rain();
    this.snow();
    this.plant(-7.75, 2.5, 1);
    this.plant(5.05, -3.35, 1.3);
    this.plant(9.1, -3.1, 1.7);
  }

  update(t, still, air, flash) {
    this.air = air;
    this.evening = lamps(air);
    const tint = air.tint.clone().lerp(new THREE.Color('#8C97AB').multiply(air.tint), air.gray * 0.55).addScalar(flash * 0.35);
    const white = new THREE.Color('#F2F6FC');
    for (const [material, day, snowy] of this.outside) material.color.copy(day).lerp(white, snowy ? air.snow * 0.72 : 0).multiply(tint).multiplyScalar(snowy ? 1 + air.snow * air.night * 0.9 : 1);
    for (const move of this.moving) move(still ? 0 : t);
  }

  // Unlit paint for the view, which follows the time of day.
  scenery(color, extra, snowy = false) {
    const material = unlit(color, extra);
    this.outside.push([material, new THREE.Color(color), snowy]);
    return material;
  }

  floor() {
    const wood = picture(2048, 2048, (pen, w, h) => {
      const roll = dice(7), rows = 22, tall = h / rows;
      for (let row = 0; row < rows; row++) {
        for (let x = -roll() * 500; x < w;) {
          const long = 380 + roll() * 420;
          pen.fillStyle = 'hsl(' + (27 + roll() * 5) + ' ' + (40 + roll() * 9) + '% ' + (55 + roll() * 9) + '%)';
          pen.fillRect(x, row * tall, long, tall);
          pen.strokeStyle = 'rgba(92,56,24,.13)';
          for (let line = 0; line < 5; line++) {
            const y = row * tall + roll() * tall;
            pen.beginPath();
            pen.moveTo(x, y);
            pen.bezierCurveTo(x + long * 0.3, y + 7, x + long * 0.6, y - 7, x + long, y + 2);
            pen.stroke();
          }
          pen.fillStyle = 'rgba(66,38,16,.5)';
          pen.fillRect(x, row * tall, 2.5, tall);
          x += long;
        }
        pen.fillRect(0, row * tall, w, 2.5);
      }
    });
    wood.redraw();
    const floor = add(this.scene, new THREE.PlaneGeometry(RIGHT - LEFT, FRONT - BACK), matte('#FFFFFF', { map: wood.texture, roughness: 0.42 }), (LEFT + RIGHT) / 2, 0, (FRONT + BACK) / 2);
    floor.rotation.x = -Math.PI / 2;
    floor.castShadow = false;

    const weave = picture(1024, 256, (pen, w, h) => {
      pen.fillStyle = '#DEDDDB';
      pen.fillRect(0, 0, w, h);
      for (const [inset, color, line] of [[10, '#3E8FF5', 9], [28, '#C4C4C4', 3], [40, '#C6C6C6', 7]]) {
        pen.strokeStyle = color;
        pen.lineWidth = line;
        pen.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
      }
    });
    weave.redraw();
    const rug = add(this.scene, new THREE.PlaneGeometry(13.4, 3.1), matte('#FFFFFF', { map: weave.texture, roughness: 1 }), -1, 0.012, 2.35);
    rug.rotation.x = -Math.PI / 2;
    rug.castShadow = false;
  }

  walls() {
    const wide = RIGHT - LEFT, outline = new THREE.Shape(), { left, right, bottom, top } = WINDOW;
    outline.moveTo(LEFT, 0).lineTo(RIGHT, 0).lineTo(RIGHT, TALL).lineTo(LEFT, TALL);
    const opening = new THREE.Path();
    opening.moveTo(left, bottom).lineTo(left, top).lineTo(right, top).lineTo(right, bottom);
    outline.holes.push(opening);
    add(this.scene, new THREE.ExtrudeGeometry(outline, { depth: 0.3, bevelEnabled: false }), WALL, 0, 0, BACK - 0.3).castShadow = false;
    const mid = (LEFT + RIGHT) / 2, long = FRONT - BACK;
    for (const x of [LEFT, RIGHT]) {
      const side = x === LEFT ? 1 : -1;
      flat(this.scene, new THREE.BoxGeometry(0.3, TALL, long), WALL, x - side * 0.15, TALL / 2, (FRONT + BACK) / 2).receiveShadow = true;
      add(this.scene, box(0.08, 1.7, long), CREAM, x + side * 0.02, 0.85, (FRONT + BACK) / 2).castShadow = false;
      add(this.scene, box(0.18, 0.1, long, 0.03), CREAM, x + side * 0.06, 1.72, (FRONT + BACK) / 2).castShadow = false;
    }
    add(this.scene, box(wide, 1.7, 0.08), CREAM, mid, 0.85, BACK + 0.02).castShadow = false;
    add(this.scene, box(wide, 0.1, 0.18, 0.03), CREAM, mid, 1.72, BACK + 0.06);
    add(this.scene, box(wide, 0.24, 0.16, 0.03), CREAM, mid, 0.12, BACK + 0.07);
    for (let x = LEFT + 1; x < RIGHT - 0.5; x += 1.5) add(this.scene, box(1.2, 1.05, 0.05, 0.02), CREAM, x, 0.97, BACK + 0.07);
  }

  // Layers with real distance between them, so that the view shifts as you turn the room.
  view() {
    const sky = picture(8, 256, (pen, w, h, air) => {
      const cover = new THREE.Color('#A9B6C9').multiply(air.tint), fade = pen.createLinearGradient(0, 0, 0, h);
      for (const [at, color] of [[0.22, air.high], [0.44, air.middle], [0.64, air.low]]) fade.addColorStop(at, '#' + color.clone().lerp(cover, air.gray * 0.85).getHexString());
      pen.fillStyle = fade;
      pen.fillRect(0, 0, w, h);
    });
    flat(this.scene, new THREE.PlaneGeometry(32, 10), unlit('#FFFFFF', { map: sky.texture }), 0, 2, -13.2);
    let painted = '';
    this.moving.push(() => {
      const { high, low, gray } = this.air, key = high.getHexString() + low.getHexString() + gray.toFixed(2);
      if (key !== painted) sky.redraw(this.air);
      painted = key;
    });

    const disc = picture(256, 256, (pen) => {
      const halo = pen.createRadialGradient(128, 128, 0, 128, 128, 128);
      for (const [at, alpha] of [[0, 1], [0.17, 1], [0.2, 0.55], [0.5, 0.18], [1, 0]]) halo.addColorStop(at, 'rgba(255,246,214,' + alpha + ')');
      pen.fillStyle = halo;
      pen.fillRect(0, 0, 256, 256);
    });
    disc.redraw();
    const shining = unlit('#FFFFFF', { map: disc.texture, transparent: true, depthWrite: false });
    const sun = flat(this.scene, new THREE.PlaneGeometry(3.4, 3.4), shining, 0, 3, -13.1);
    this.moving.push(() => {
      const { sunX, sunY, night, gray } = this.air;
      sun.position.set(sunX, sunY, -13.1);
      shining.opacity = Math.max(0, 1 - night * 1.5) * (1 - gray * 0.95);
    });

    const town = picture(2048, 640, (pen, w, h) => { // in the haze
      const roll = dice(31);
      for (let at = w * 0.27; at < w * 0.5; at += 13 + roll() * 12) {
        const tall = 26 + roll() * 84 * Math.sin((at / w - 0.27) / 0.23 * Math.PI), wide = 13 + roll() * 12;
        pen.fillStyle = 'rgba(126,136,178,.8)';
        pen.fillRect(at, h * 0.62 - tall, wide, tall + 60);
        pen.fillStyle = 'rgba(255,236,180,.9)';
        for (let i = 0; i < 4; i++) pen.fillRect(at + 3 + roll() * (wide - 7), h * 0.62 - roll() * tall, 2.5, 3.5);
      }
    });
    town.redraw();
    flat(this.scene, new THREE.PlaneGeometry(32, 10), this.scenery('#FFFFFF', { map: town.texture, transparent: true, depthWrite: false }), 0, 2, -13);

    const night = picture(2048, 640, (pen, w, h) => {
      const roll = dice(77);
      pen.fillStyle = '#FFFFFF';
      for (let i = 0; i < 260; i++) {
        pen.globalAlpha = 0.35 + roll() * 0.65;
        pen.beginPath();
        pen.arc(roll() * w, h * (0.2 + roll() * 0.28), 0.8 + roll() * 1.5, 0, 7);
        pen.fill();
      }
      pen.globalAlpha = 1;
      const x = w * 0.565, y = h * 0.36, halo = pen.createRadialGradient(x, y, 20, x, y, 130);
      halo.addColorStop(0, 'rgba(214,226,255,.55)');
      halo.addColorStop(1, 'rgba(214,226,255,0)');
      pen.fillStyle = halo;
      pen.fillRect(x - 130, y - 130, 260, 260);
      pen.fillStyle = '#FFF8E4';
      pen.beginPath();
      pen.arc(x, y, 27, 0, 7);
      pen.fill();
      pen.fillStyle = '#FFD98A'; // windows of the town
      for (let i = 0; i < 46; i++) pen.fillRect(w * (0.3 + roll() * 0.17), h * (0.52 + roll() * 0.09), 3, 4);
    });
    night.redraw();
    const dark = unlit('#FFFFFF', { map: night.texture, transparent: true, opacity: 0, depthWrite: false });
    flat(this.scene, new THREE.PlaneGeometry(32, 10), dark, 0, 2, -12.9);
    this.moving.push(() => { dark.opacity = Math.max(0, this.air.night - 0.12) * (1 - this.air.gray * 0.85); });

    const puff = picture(512, 200, (pen) => {
      for (const [x, y, r] of [[110, 130, 60], [190, 95, 78], [285, 85, 84], [370, 118, 66], [430, 140, 44], [240, 138, 70]]) {
        const soft = pen.createRadialGradient(x, y, 0, x, y, r);
        soft.addColorStop(0, 'rgba(255,252,246,.95)');
        soft.addColorStop(0.55, 'rgba(255,246,232,.6)');
        soft.addColorStop(1, 'rgba(255,240,220,0)');
        pen.fillStyle = soft;
        pen.fillRect(x - r, y - r, r * 2, r * 2);
      }
    });
    puff.redraw();
    // the first four are always there, the rest come with dull weather
    [[-6, 4.25, 1.1, 0.12], [-1, 3.75, 0.8, 0.08], [4, 4.4, 1.25, 0.1], [9, 3.9, 0.9, 0.09], [-8, 3.7, 1.9, 0.14], [-3.5, 4.4, 2.0, 0.12], [1.5, 3.9, 1.8, 0.15], [6, 4.3, 2.1, 0.13]].forEach(([x, y, size, speed], i) => {
      const cloud = flat(this.scene, new THREE.PlaneGeometry(2.8 * size, 1.1 * size), this.scenery('#FFFFFF', { map: puff.texture, transparent: true, depthWrite: false }), x, y, -12.6 + i * 0.1);
      this.moving.push((t) => {
        cloud.position.x = ((x + t * speed + 10) % 20) - 10;
        cloud.material.opacity = i < 4 ? this.air.clouds : this.air.gray;
      });
    });

    [[-11.8, 1.75, 0.42, '#A9B2CB', 3], [-10.8, 1.55, 0.36, '#8FB09E', 11], [-9.6, 1.45, 0.3, '#6B9C7E', 5], [-8.4, 1.45, 0.22, '#4C8566', 19]].forEach(([z, high, swell, color, seed]) => {
      const hill = new THREE.Shape();
      hill.moveTo(-16, -4);
      for (let x = -16; x <= 16; x += 0.4) hill.lineTo(x, high + swell * (Math.sin(x * 0.55 + seed) + 0.5 * Math.sin(x * 1.3 + seed * 2)));
      hill.lineTo(16, -4);
      flat(this.scene, new THREE.ShapeGeometry(hill), this.scenery(color, {}, true), 0, 0, z);
    });
    const roll = dice(5), greens = ['#3F7A5A', '#4F8F68', '#2F6A4E'].map((color) => this.scenery(color, {}, true)), trunk = this.scenery('#6B4B33');
    for (let i = 0; i < 17; i++) {
      const x = -7 + i * 0.85 + roll() * 0.5, size = 0.55 + roll() * 0.5, z = -7.6 - roll() * 0.6;
      flat(this.scene, rod(0.04, 0.7), trunk, x, 1.25, z);
      flat(this.scene, i % 3 ? new THREE.ConeGeometry(0.34 * size, 1.25 * size, 12) : ball(0.36 * size), greens[i % 3], x, 1.55 + size * 0.45, z);
    }
  }

  window() {
    const { left, right, bottom, top } = WINDOW, mid = (left + right) / 2, wide = right - left, tall = top - bottom;
    for (const x of [left, right]) add(this.scene, box(0.16, tall + 0.2, 0.42, 0.03), CREAM, x, (top + bottom) / 2, BACK);
    add(this.scene, box(wide + 0.3, 0.16, 0.42, 0.03), CREAM, mid, top, BACK);
    add(this.scene, box(wide + 0.6, 0.12, 0.75, 0.04), CREAM, mid, bottom, BACK + 0.2);
    for (let i = 1; i < 5; i++) add(this.scene, box(0.08, tall, 0.12, 0.02), CREAM, left + wide * i / 5, (top + bottom) / 2, BACK - 0.05);
    add(this.scene, box(wide, 0.07, 0.12, 0.02), CREAM, mid, top - 0.85, BACK - 0.05);

    const linen = matte('#F7F6F4', { side: THREE.DoubleSide, roughness: 1 });
    for (const x of [left - 0.35, right + 0.35]) {
      const cloth = new THREE.PlaneGeometry(1.15, tall + 1.3, 60, 1), points = cloth.attributes.position;
      for (let i = 0; i < points.count; i++) points.setZ(i, Math.sin(points.getX(i) * 27) * 0.075);
      cloth.computeVertexNormals();
      add(this.scene, cloth, linen, x, (top + bottom) / 2 - 0.35, BACK + 0.32);
    }
    add(this.scene, rod(0.035, wide + 2.6), BRASS, mid, top + 0.3, BACK + 0.32).rotation.z = Math.PI / 2;
    [-4.2, -2.55, 1.3, 3.0].forEach((x, i) => this.pot(x, bottom + 0.06, BACK + 0.32, i));
  }

  pot(x, y, z, kind) {
    const pot = new THREE.Group(), clay = [gloss('#C9714A'), gloss('#F2F1EF'), gloss('#3E8FF5'), gloss('#8A8A8A')][kind % 4];
    add(pot, rod(0.15, 0.24, 0.1), clay, 0, 0.12, 0);
    for (let i = 0; i < 7; i++) {
      const turn = i * 0.9, blade = add(pot, ball(0.07), LEAF, Math.sin(turn) * 0.09, 0.36 + (i % 3) * 0.05, Math.cos(turn) * 0.09);
      blade.scale.set(0.55, 2, 0.35);
      blade.rotation.set(Math.cos(turn) * 0.5, 0, -Math.sin(turn) * 0.5);
    }
    if (kind % 2) for (const [dx, dy] of [[-0.08, 0.52], [0.09, 0.56], [0, 0.63]]) add(pot, ball(0.06), matte(kind === 1 ? '#E58B6B' : '#F2C75C'), dx, dy, 0.04);
    pot.position.set(x, y, z);
    this.scene.add(pot);
  }

  shelf(x) {
    const roll = dice(23), colors = ['#3E8FF5', '#F5F5F5', '#404040', '#A3A3A3', '#B9D7FC', '#D4D4D4', '#737373'];
    add(this.scene, box(2.1, 4.7, 0.1, 0.02), OAK, x, 2.35, BACK + 0.2);
    for (const side of [-1.05, 1.05]) add(this.scene, box(0.09, 4.7, 0.62, 0.02), OAK, x + side, 2.35, BACK + 0.48);
    for (let row = 0; row < 5; row++) {
      const y = 0.1 + row * 1.13;
      add(this.scene, box(2.1, 0.08, 0.62, 0.02), OAK, x, y, BACK + 0.48);
      if (row === 4) break;
      const gap = row % 2 ? 0.55 : -0.95; // leaves room for an ornament on every other shelf
      for (let at = x - 0.93; at < x + 0.85;) {
        const width = 0.09 + roll() * 0.08, height = 0.58 + roll() * 0.28;
        if (!(row % 2) || at + width < x + gap - 0.12) add(this.scene, box(width, height, 0.38, 0.012), matte(colors[Math.floor(roll() * 7)]), at + width / 2, y + 0.04 + height / 2, BACK + 0.5);
        at += width + 0.012;
      }
      if (row === 1) { // globe
        add(this.scene, ball(0.24), gloss('#7DB6FB'), x + gap, y + 0.42, BACK + 0.52);
        add(this.scene, new THREE.TorusGeometry(0.27, 0.018, 10, 36), BRASS, x + gap, y + 0.42, BACK + 0.52).rotation.y = 0.5;
        add(this.scene, rod(0.05, 0.12, 0.16), BRASS, x + gap, y + 0.1, BACK + 0.52);
      } else if (row === 3) this.pot(x + gap, y + 0.04, BACK + 0.52, 1);
    }
    this.pot(x - 0.5, 4.66, BACK + 0.5, 0);
    this.pot(x + 0.35, 4.66, BACK + 0.5, 3);
  }

  corner() { // armchair and floor lamp
    const chair = new THREE.Group(), velvet = matte('#B9BABD', { roughness: 0.9 });
    add(chair, box(1.25, 0.42, 1.1, 0.14), velvet, 0, 0.5, 0);
    add(chair, box(1.25, 1.2, 0.32, 0.15), velvet, 0, 0.98, -0.46).rotation.x = -0.12;
    for (const side of [-0.6, 0.6]) add(chair, box(0.26, 0.72, 1.1, 0.12), velvet, side, 0.62, 0);
    const cushion = add(chair, box(0.56, 0.5, 0.2, 0.09), matte('#3E8FF5'), 0.08, 0.95, -0.2);
    cushion.rotation.set(-0.3, 0, 0.16);
    for (const x of [-0.5, 0.5]) for (const z of [-0.42, 0.42]) add(chair, rod(0.04, 0.26, 0.025), OAK, x, 0.15, z);
    chair.position.set(-8.55, 0, -1.2);
    chair.rotation.y = 0.75;
    this.scene.add(chair);
    shade(this.scene, -8.5, -1.15, 2.5, 2.3);
    shade(this.scene, 6.85, -0.2, 3.3, 7);

    const lamp = new THREE.Group();
    add(lamp, rod(0.26, 0.05), BRASS, 0, 0.03, 0);
    add(lamp, rod(0.025, 2.7), BRASS, 0, 1.4, 0);
    flat(lamp, rod(0.27, 0.5, 0.42, 36), glow('#FFD9A0', 1.1), 0, 2.85, 0);
    const light = new THREE.PointLight('#FFC27A', 9, 6, 1.7);
    light.position.y = 2.6;
    lamp.add(light);
    lamp.position.set(-9.3, 0, -2.9);
    this.scene.add(lamp);
    const halo = this.halo(-9.3, 2.85, -2.75, 3.4);
    this.moving.push(() => { light.intensity = 7 + this.evening * 19; halo.opacity = 0.3 + this.evening * 0.35; });
  }

  halo(x, y, z, size) {
    if (!this.shine) {
      this.shine = picture(128, 128, (pen) => {
        const soft = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
        for (const [at, alpha] of [[0, 0.95], [0.18, 0.5], [0.45, 0.16], [1, 0]]) soft.addColorStop(at, 'rgba(255,196,104,' + alpha + ')');
        pen.fillStyle = soft;
        pen.fillRect(0, 0, 128, 128);
      });
      this.shine.redraw();
    }
    const material = new THREE.SpriteMaterial({ map: this.shine.texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const sprite = new THREE.Sprite(material);
    sprite.position.set(x, y, z);
    sprite.scale.setScalar(size);
    this.scene.add(sprite);
    return material;
  }

  gallery() {
    const art = [
      (pen, w, h) => { // sunrise
        pen.fillStyle = '#F5F5F5'; pen.fillRect(0, 0, w, h);
        pen.fillStyle = '#4796F6'; pen.beginPath(); pen.arc(w / 2, h * 0.5, w * 0.24, 0, 7); pen.fill();
        ['#D4D4D4', '#A3A3A3', '#525252'].forEach((color, i) => { pen.fillStyle = color; pen.beginPath(); pen.ellipse(w * (0.3 + i * 0.2), h * (0.98 + i * 0.04), w * 0.7, h * (0.36 - i * 0.07), 0, 0, 7); pen.fill(); });
      },
      (pen, w, h) => { // leaves
        pen.fillStyle = '#F5F5F5'; pen.fillRect(0, 0, w, h);
        pen.strokeStyle = '#2F6A4E'; pen.lineWidth = 5; pen.beginPath(); pen.moveTo(w / 2, h * 0.9); pen.lineTo(w / 2, h * 0.16); pen.stroke();
        for (let i = 0; i < 10; i++) { pen.fillStyle = i % 3 ? '#4C8566' : '#60A5FA'; pen.beginPath(); pen.ellipse(w / 2 + (i % 2 ? 1 : -1) * w * 0.17, h * (0.8 - i * 0.063), w * 0.17, h * 0.045, (i % 2 ? -1 : 1) * 0.6, 0, 7); pen.fill(); }
      },
    ];
    const hang = (paint, w, h, x, y, z, turn = 0) => {
      const canvas = picture(300, Math.round(300 * h / w), paint), frame = new THREE.Group();
      canvas.redraw();
      add(frame, box(w + 0.2, h + 0.2, 0.09, 0.02), OAK);
      flat(frame, new THREE.PlaneGeometry(w, h), matte('#FFFFFF', { map: canvas.texture }), 0, 0, 0.055);
      frame.position.set(x, y, z);
      frame.rotation.y = turn;
      this.scene.add(frame);
    };
    hang(art[0], 1.15, 1.45, 5.75, 3.75, BACK + 0.07);
    hang(art[1], 0.95, 1.25, 9.1, 3.95, BACK + 0.07);
    hang(art[1], 1.3, 1.7, LEFT + 0.07, 3.9, -1.4, Math.PI / 2);
    hang(art[0], 1.3, 1.7, RIGHT - 0.07, 3.9, -1.2, -Math.PI / 2);

    const clock = new THREE.Group(), face = picture(256, 256, (pen) => { // shows your local time
      pen.fillStyle = '#FFFDF6';
      pen.fillRect(0, 0, 256, 256);
      pen.translate(128, 128);
      pen.fillStyle = '#262626';
      for (let i = 0; i < 12; i++) { pen.fillRect(-4, -112, i % 3 ? 5 : 9, i % 3 ? 14 : 24); pen.rotate(Math.PI / 6); }
    });
    face.redraw();
    flat(clock, new THREE.CircleGeometry(0.56, 48), matte('#FFFFFF', { map: face.texture }), 0, 0, 0.02);
    add(clock, new THREE.TorusGeometry(0.58, 0.06, 16, 56), BRASS, 0, 0, 0.03);
    const hands = [[0.3, 0.05], [0.44, 0.035]].map(([long, wide], i) => {
      const hand = new THREE.Group();
      flat(hand, box(wide, long, 0.02, 0.008), INK, 0, long / 2 - 0.04, 0.05 + i * 0.02);
      clock.add(hand);
      return hand;
    });
    clock.position.set(7.45, 4.0, BACK + 0.06);
    this.scene.add(clock);
    this.moving.push(() => {
      const now = new Date(), minutes = now.getMinutes() + now.getSeconds() / 60;
      hands[0].rotation.z = -(now.getHours() % 12 + minutes / 60) / 12 * Math.PI * 2;
      hands[1].rotation.z = -minutes / 60 * Math.PI * 2;
    });
  }

  lights() { // a string of warm bulbs along the back wall
    const at = (x) => 5.72 - 0.26 * Math.abs(Math.sin((x - LEFT) / (RIGHT - LEFT) * Math.PI * 5)), wire = [];
    for (let x = LEFT; x <= RIGHT; x += 0.2) wire.push(new THREE.Vector3(x, at(x), BACK + 0.5));
    flat(this.scene, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wire), 200, 0.012, 6), INK, 0, 0, 0);
    const shades = [0, 1, 2].map(() => glow('#FFB44F', 1.8)), halos = [];
    for (let i = 0; i < 30; i++) {
      const x = LEFT + 0.35 + i * 0.67;
      flat(this.scene, ball(0.062), shades[i % 3], x, at(x) - 0.08, BACK + 0.5);
      halos.push(this.halo(x, at(x) - 0.08, BACK + 0.6, 0.8));
    }
    this.moving.push((t) => {
      const twinkle = (i) => 1 + Math.sin(t * 1.3 + i * 2.1) * 0.22;
      shades.forEach((lamp, i) => { lamp.emissiveIntensity = 2 * twinkle(i); });
      halos.forEach((halo, i) => { halo.opacity = (0.45 + this.evening * 0.5) * twinkle(i); });
    });
  }

  sunlight() { // soft beams from the window, and the light they leave on the floor
    const beam = picture(64, 256, (pen, w, h) => {
      const down = pen.createLinearGradient(0, 0, 0, h);
      down.addColorStop(0, 'rgba(255,226,170,.9)');
      down.addColorStop(1, 'rgba(255,226,170,0)');
      pen.fillStyle = down;
      pen.fillRect(0, 0, w, h);
      pen.globalCompositeOperation = 'destination-in';
      const across = pen.createLinearGradient(0, 0, w, 0);
      for (const [stop, alpha] of [[0, 0], [0.3, 1], [0.7, 1], [1, 0]]) across.addColorStop(stop, 'rgba(0,0,0,' + alpha + ')');
      pen.fillStyle = across;
      pen.fillRect(0, 0, w, h);
    });
    beam.redraw();
    for (let i = 0; i < 5; i++) {
      const light = unlit('#FFE3B0', { map: beam.texture, transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const shaft = flat(this.scene, new THREE.PlaneGeometry(1.5, 7.4), light, -3.6 + i * 1.75, 2.5, -1.3);
      shaft.rotation.set(-0.95, 0, 0.16);
      this.moving.push((t) => { light.opacity = (0.15 + Math.sin(t * 0.35 + i) * 0.04) * Math.max(0, 1 - this.evening * 0.95); });
    }
  }

  dust() {
    const roll = dice(41), count = 110, spots = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) spots.set([-7 + roll() * 13, 0.6 + roll() * 4.6, -3.6 + roll() * 6.5], i * 3);
    const speck = picture(32, 32, (pen) => {
      const soft = pen.createRadialGradient(16, 16, 0, 16, 16, 16);
      soft.addColorStop(0, 'rgba(255,244,214,1)');
      soft.addColorStop(1, 'rgba(255,244,214,0)');
      pen.fillStyle = soft;
      pen.fillRect(0, 0, 32, 32);
    });
    speck.redraw();
    const shape = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(spots, 3));
    const motes = new THREE.Points(shape, new THREE.PointsMaterial({ map: speck.texture, size: 0.07, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scene.add(motes);
    this.moving.push((t) => motes.position.set(Math.sin(t * 0.11) * 0.6, Math.sin(t * 0.17) * 0.35, Math.cos(t * 0.09) * 0.4));
  }

  // Both fall in a loop outside the window.
  rain() {
    const roll = dice(51), count = 420, ends = new Float32Array(count * 6), high = 6.5;
    const drops = Array.from({ length: count }, () => [-7.5 + roll() * 14, roll() * high, -7.3 + roll() * 2.5, 7 + roll() * 4]);
    const shape = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(ends, 3));
    const paint = new THREE.LineBasicMaterial({ color: '#E4EEFF', transparent: true, depthWrite: false });
    const lines = new THREE.LineSegments(shape, paint);
    lines.frustumCulled = false;
    this.scene.add(lines);
    this.moving.push((t) => {
      lines.visible = this.air.rain > 0.02;
      if (!lines.visible) return;
      paint.opacity = this.air.rain * 0.55;
      drops.forEach(([x, y, z, speed], i) => {
        const at = high - ((high - y + t * speed) % high);
        ends.set([x - at * 0.08, at, z, x - at * 0.08 - 0.025, at + 0.32, z], i * 6);
      });
      shape.attributes.position.needsUpdate = true;
    });
  }

  snow() {
    const roll = dice(61), count = 340, spots = new Float32Array(count * 3), high = 6.5;
    const flakes = Array.from({ length: count }, () => [-7.5 + roll() * 14, roll() * high, -8 + roll() * 3.2, 0.5 + roll() * 0.6]);
    const shape = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(spots, 3));
    const paint = new THREE.PointsMaterial({ color: '#FFFFFF', size: 0.085, transparent: true, depthWrite: false, toneMapped: false });
    const points = new THREE.Points(shape, paint);
    points.frustumCulled = false;
    this.scene.add(points);
    this.moving.push((t) => {
      points.visible = this.air.snow > 0.02;
      if (!points.visible) return;
      paint.opacity = this.air.snow * 0.95;
      flakes.forEach(([x, y, z, speed], i) => spots.set([x + Math.sin(t * 0.8 + i) * 0.25, high - ((high - y + t * speed) % high), z], i * 3));
      shape.attributes.position.needsUpdate = true;
    });
  }

  plant(x, z, size) {
    const plant = new THREE.Group(), leaves = new THREE.Group();
    add(plant, rod(0.32, 0.5, 0.22), gloss('#F2F1EF'), 0, 0.25, 0);
    add(plant, rod(0.29, 0.03), matte('#4A3827'), 0, 0.49, 0);
    for (let i = 0; i < 13; i++) {
      const blade = add(leaves, ball(0.17), LEAF), turn = i * 2.4, lean = 0.25 + (i % 4) * 0.2;
      blade.scale.set(0.5, 2.3, 0.16);
      blade.position.set(Math.sin(turn) * lean * 0.6, 0.85 + (i % 3) * 0.16, Math.cos(turn) * lean * 0.6);
      blade.rotation.set(Math.cos(turn) * lean, turn, -Math.sin(turn) * lean, 'YXZ');
    }
    plant.add(leaves);
    plant.position.set(x, 0, z);
    plant.scale.setScalar(size);
    this.scene.add(plant);
    this.moving.push((t) => { leaves.rotation.z = Math.sin(t * 0.8 + x) * 0.025; });
  }
}
