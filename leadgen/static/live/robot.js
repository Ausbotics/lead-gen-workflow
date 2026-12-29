// One robot: shared body, with its own headgear, tool and way of working.
import * as THREE from 'three';
import { TRICKS } from './tricks.js';
import { add, ball, box, gloss, glow, matte, metal, pill, rod } from './shapes.js';

const SHELL = gloss('#FAFAFA'), DARK = gloss('#262626'), JOINT = metal('#A3A3A3'), RUBBER = matte('#262626');
const VISOR = gloss('#0A0A0A', { roughness: 0.08, clearcoat: 1 }), BRASS = metal('#C9A24A'), PAPER = matte('#FFFFFF');
const ACCENT = { discovery: '#3E8FF5', research: '#5BA2F8', qualification: '#2F7FE6', drafting: '#3E8FF5' /* light lifts these to blue 400 */ };

const HEADGEAR = {
  discovery(head) { // explorer's hat
    const felt = matte('#B08A55');
    add(head, rod(0.62, 0.05, 0.62, 40), felt, 0, 0.62, 0);
    add(head, rod(0.31, 0.3, 0.4, 32), felt, 0, 0.78, -0.02);
    add(head, rod(0.395, 0.07, 0.41, 32), DARK, 0, 0.68, -0.02);
  },
  research(head) { // round glasses
    for (const x of [-0.17, 0.17]) add(head, new THREE.TorusGeometry(0.145, 0.022, 12, 36), BRASS, x, 0.34, 0.375);
    add(head, rod(0.018, 0.06), BRASS, 0, 0.35, 0.385).rotation.z = Math.PI / 2;
    for (const x of [-0.4, 0.4]) add(head, box(0.02, 0.025, 0.36, 0.01), BRASS, x, 0.36, 0.2);
  },
  qualification(head, accent) { // headset with a microphone
    add(head, new THREE.TorusGeometry(0.45, 0.035, 12, 40, Math.PI), DARK, 0, 0.36, 0);
    for (const x of [-0.46, 0.46]) add(head, rod(0.15, 0.1), accent, x, 0.34, 0).rotation.z = Math.PI / 2;
    const boom = add(head, pill(0.017, 0.32), DARK, 0.38, 0.14, 0.24);
    boom.rotation.set(1.15, 0, 0.35);
    add(head, ball(0.045), DARK, 0.29, 0.08, 0.4);
  },
  drafting(head, accent) { // beret
    const beret = add(head, ball(0.47), accent, -0.06, 0.63, -0.02);
    beret.scale.set(1, 0.32, 0.95);
    beret.rotation.z = 0.2;
    add(head, pill(0.02, 0.06), accent, -0.09, 0.8, -0.02);
  },
};

const TOOLS = {
  discovery(hand) {
    const lens = new THREE.MeshPhysicalMaterial({ color: '#DCE6FB', transparent: true, opacity: 0.35, roughness: 0.05, clearcoat: 1 });
    add(hand, rod(0.03, 0.26), matte('#7A5A35'), 0, 0.02, 0.1);
    add(hand, new THREE.TorusGeometry(0.17, 0.03, 14, 36), BRASS, 0, 0.32, 0.1);
    add(hand, rod(0.16, 0.015, 0.16, 36), lens, 0, 0.32, 0.1).rotation.x = Math.PI / 2;
  },
  research(hand) {
    const book = new THREE.Group();
    for (const side of [-1, 1]) {
      const cover = add(book, box(0.26, 0.025, 0.36, 0.01), gloss('#3E8FF5'), side * 0.125, 0, 0);
      const leaf = add(book, box(0.23, 0.035, 0.32, 0.01), PAPER, side * 0.12, 0.025, 0);
      cover.rotation.z = leaf.rotation.z = side * 0.16;
    }
    book.position.set(-0.22, 0.02, 0.2);
    book.rotation.x = 1.0;
    hand.add(book);
  },
  qualification(hand) {
    add(hand, ball(0.075), matte('#7A5A35'), 0, 0.03, 0.08);
    add(hand, rod(0.04, 0.16, 0.055), matte('#7A5A35'), 0, -0.08, 0.08);
    add(hand, box(0.3, 0.07, 0.2, 0.02), BRASS, 0, -0.18, 0.08);
    add(hand, box(0.28, 0.03, 0.18, 0.01), RUBBER, 0, -0.225, 0.08);
  },
  drafting(hand) {
    const pencil = new THREE.Group();
    add(pencil, rod(0.034, 0.42, 0.034, 6), gloss('#D9AE4C'));
    add(pencil, rod(0.034, 0.06), matte('#C2542D'), 0, 0.24, 0);
    add(pencil, rod(0.034, 0.09, 0.006, 6), matte('#E9D3AC'), 0, -0.25, 0);
    pencil.position.set(0, -0.04, 0.09);
    pencil.rotation.x = -0.45;
    hand.add(pencil);
  },
};

// Poses, scaled by k: 0 resting, 1 working. A negative shoulder or elbow angle lifts the arm forward.
const WORK = {
  discovery(r, t, k) {
    r.offset = Math.sin(t * 1.3) * 0.55 * k;
    r.stride = Math.max(r.stride, Math.abs(Math.cos(t * 1.3)) * 0.8 * k);
    r.turn = Math.cos(t * 1.3) * 0.7 * k;
    r.right.shoulder.rotation.x = (-0.9 + Math.sin(t * 3) * 0.1) * k;
    r.right.elbow.rotation.x = -1.1 * k;
    r.head.rotation.x = 0.15 * k;
  },
  research(r, t, k) {
    r.right.shoulder.rotation.x = r.left.shoulder.rotation.x = -0.55 * k;
    r.right.elbow.rotation.x = -1.15 * k;
    r.right.shoulder.rotation.z = -0.25 * k;
    r.left.elbow.rotation.x = (-1.05 - Math.max(0, Math.sin(t * 2.2)) * 0.45) * k;
    r.head.rotation.y = Math.sin(t * 2.2) * 0.3 * k;
    r.head.rotation.x = 0.24 * k;
  },
  qualification(r, t, k) {
    const beat = (t * 0.9) % 1;
    const lift = beat < 0.65 ? beat / 0.65 : Math.max(0, 1 - (beat - 0.65) / 0.12);
    r.right.shoulder.rotation.x = (-0.45 - lift * 0.75) * k;
    r.right.elbow.rotation.x = (-0.85 - lift * 0.35) * k;
    r.left.shoulder.rotation.x = -0.4 * k;
    r.left.elbow.rotation.x = -0.9 * k;
    r.head.rotation.x = (0.28 - lift * 0.22) * k;
  },
  drafting(r, t, k) {
    r.right.shoulder.rotation.x = -0.6 * k;
    r.right.elbow.rotation.x = (-0.85 + Math.sin(t * 11) * 0.06) * k;
    r.right.shoulder.rotation.z = (-0.12 + Math.sin(t * 2.2) * 0.2) * k;
    r.left.shoulder.rotation.x = -0.5 * k;
    r.left.elbow.rotation.x = -0.9 * k;
    r.head.rotation.x = 0.28 * k;
    r.head.rotation.z = Math.sin(t * 1.1) * 0.07 * k;
  },
};

function limb(parent, x, y, upper, lower, radius) {
  const shoulder = new THREE.Group();
  shoulder.position.set(x, y, 0);
  parent.add(shoulder);
  add(shoulder, ball(radius * 1.35), JOINT);
  add(shoulder, pill(radius, upper * 0.6), SHELL, 0, -upper / 2, 0);
  const elbow = new THREE.Group();
  elbow.position.set(0, -upper, 0);
  shoulder.add(elbow);
  add(elbow, ball(radius * 1.05), JOINT);
  add(elbow, pill(radius * 1.12, lower * 0.5), SHELL, 0, -lower / 2, 0);
  return { shoulder, elbow, lower };
}

export class Robot {
  constructor(agent, x, home = -1.9, desk = -0.8) {
    Object.assign(this, { agent, x, home, desk, busy: false, energy: 0, cheer: 0, hover: false, asking: false, trick: null });
    this.group = new THREE.Group();
    this.group.userData.pick = { kind: 'agent', id: agent };
    this.group.position.set(x, 0, home);
    this.group.scale.setScalar(1.5);
    this.build();
  }

  build() {
    const accent = gloss(ACCENT[this.agent]);
    const body = this.body = new THREE.Group();
    this.group.add(body);
    // torso: a turned shell with a seam, a belt and a lit chest panel
    const profile = [[0, 0], [0.24, 0.01], [0.33, 0.08], [0.39, 0.26], [0.41, 0.46], [0.36, 0.64], [0.2, 0.74], [0, 0.76]];
    const curve = new THREE.SplineCurve(profile.map(([a, b]) => new THREE.Vector2(a, b))).getPoints(40);
    const torso = add(body, new THREE.LatheGeometry(curve, 48), SHELL, 0, 0.66, 0);
    torso.scale.z = 0.86;
    const belt = add(body, new THREE.TorusGeometry(0.345, 0.045, 14, 48), accent, 0, 0.78, 0);
    belt.rotation.x = Math.PI / 2;
    belt.scale.y = 0.86;
    add(body, box(0.4, 0.27, 0.08, 0.05), DARK, 0, 1.13, 0.31);
    this.panel = [-0.11, 0, 0.11].map((x) => add(body, box(0.06, 0.15, 0.03, 0.015), glow('#7DB6FB', 0.5), x, 1.13, 0.35));
    add(body, rod(0.13, 0.12), JOINT, 0, 1.44, 0);

    const head = this.head = new THREE.Group();
    head.position.set(0, 1.47, 0);
    body.add(head);
    add(head, box(0.92, 0.66, 0.68, 0.27), SHELL, 0, 0.34, 0);
    add(head, box(0.74, 0.44, 0.1, 0.05), VISOR, 0, 0.33, 0.31);
    this.eyes = [-0.17, 0.17].map((x) => add(head, pill(0.045, 0.07), glow('#A9D0FF', 1.8), x, 0.36, 0.355));
    const smile = add(head, new THREE.TorusGeometry(0.075, 0.014, 8, 20, Math.PI), glow('#A9D0FF', 1.4), 0, 0.23, 0.362);
    smile.rotation.z = Math.PI;
    if (this.agent !== 'qualification') for (const x of [-0.47, 0.47]) add(head, rod(0.1, 0.07), accent, x, 0.34, 0).rotation.z = Math.PI / 2;
    HEADGEAR[this.agent](head, accent);

    this.left = limb(body, -0.47, 1.26, 0.32, 0.3, 0.085);
    this.right = limb(body, 0.47, 1.26, 0.32, 0.3, 0.085);
    for (const arm of [this.left, this.right]) {
      arm.hand = new THREE.Group();
      arm.hand.position.set(0, -arm.lower - 0.04, 0);
      arm.elbow.add(arm.hand);
      add(arm.hand, ball(0.1), DARK);
      for (const x of [-0.045, 0.045]) add(arm.hand, pill(0.03, 0.06), DARK, x, -0.09, 0.03);
    }
    this.tool = new THREE.Group();
    this.right.hand.add(this.tool);
    TOOLS[this.agent](this.tool);
    this.legs = [-0.19, 0.19].map((x) => {
      const leg = limb(body, x, 0.68, 0.27, 0.25, 0.1);
      add(leg.elbow, box(0.25, 0.15, 0.38, 0.065), accent, 0, -0.32, 0.06);
      return leg;
    });
  }

  // Between uses of its tool, the robot turns to the computer and types.
  type(t, still) {
    const k = this.energy * (still ? 1 : THREE.MathUtils.smoothstep(Math.sin(t * 0.75), -0.25, 0.15));
    const reach = (joint, x, y = 0, z = 0) => {
      joint.rotation.set(THREE.MathUtils.lerp(joint.rotation.x, x, k), THREE.MathUtils.lerp(joint.rotation.y, y, k), THREE.MathUtils.lerp(joint.rotation.z, z, k));
    };
    [this.left, this.right].forEach((arm, i) => {
      const tap = still ? 0 : Math.max(0, Math.sin(t * 15 + i * 2.2)) * 0.2;
      reach(arm.shoulder, -0.72, 0, i ? -0.16 : 0.16);
      reach(arm.elbow, -0.78 - tap);
    });
    reach(this.head, 0.2, -0.38 + Math.sin(t * 1.7) * 0.12);
    this.offset *= 1 - k;
    this.turn *= 1 - k;
    this.stride *= 1 - k * 0.9;
    this.tool.scale.setScalar(Math.max(0.001, 1 - k));
  }

  play(name) { this.trick = { ...TRICKS[name], at: 0 }; }

  perform(dt) {
    const trick = this.trick;
    if (!trick) return;
    trick.at += dt;
    if (trick.at >= trick.seconds) this.trick = null;
    else trick.pose(this, trick.at, Math.min(1, trick.at * 6, (trick.seconds - trick.at) * 5));
  }

  update(t, dt, still) {
    const goal = this.busy ? 1 : 0, before = this.energy;
    this.energy = still ? goal : THREE.MathUtils.damp(before, goal, 3, dt);
    const speed = dt ? Math.abs(this.energy - before) / dt : 0;
    this.stride = still ? 0 : Math.min(1, speed * 1.4);
    this.offset = this.turn = 0;
    const joints = [this.left.shoulder, this.right.shoulder, this.left.elbow, this.right.elbow, this.head];
    for (const joint of joints) joint.rotation.set(0, 0, 0);
    const time = still ? 0.4 : t + this.x; // so that the four do not move in step
    const rest = 1 - this.energy;
    this.head.rotation.y = still ? 0 : Math.sin(time * 0.6) * 0.22 * rest;
    WORK[this.agent](this, time, this.energy);
    this.type(time, still);
    this.left.elbow.rotation.x -= 0.22 * rest;
    this.right.elbow.rotation.x -= 0.22 * rest;
    this.left.shoulder.rotation.z -= 0.1;
    this.right.shoulder.rotation.z += 0.1;
    if (!this.busy && this.energy > 0.05) this.turn = Math.PI * Math.min(1, this.stride * 2); // walks back

    this.cheer = Math.max(0, this.cheer - dt);
    if (this.cheer || this.asking) { // both arms up to celebrate, one hand up to ask
      const sway = still ? 0 : Math.sin(t * (this.cheer ? 11 : 3)) * 0.22;
      this.left.shoulder.rotation.z = -2.6 + sway;
      this.left.elbow.rotation.x = 0;
      if (this.cheer) this.right.shoulder.rotation.z = 2.6 - sway;
    }
    if (this.hover) this.head.rotation.z = 0.14;
    this.legs.forEach((leg, i) => {
      const swing = Math.sin(time * 9 + i * Math.PI) * this.stride;
      leg.shoulder.rotation.x = swing * 0.6;
      leg.elbow.rotation.x = Math.max(0, -swing) * 0.8;
    });
    this.group.position.set(this.x + this.offset, 0, this.home + this.energy * (this.desk - this.home));
    this.group.rotation.y = still ? 0 : THREE.MathUtils.damp(this.group.rotation.y, this.turn, 9, dt);
    this.body.position.y = still ? 0 : Math.abs(Math.sin(time * 9)) * 0.05 * this.stride + Math.sin(time * 1.8) * 0.01
      + (this.cheer ? Math.abs(Math.sin(t * 7)) * 0.18 : 0);
    this.body.rotation.set(0, 0, 0);
    this.squint = 1;
    if (still) this.trick = null;
    this.perform(dt);
    const blink = !still && time % 3.7 < 0.11 ? 0.12 : this.squint;
    for (const eye of this.eyes) eye.scale.y = blink;
    this.panel.forEach((bar, i) => {
      bar.scale.y = this.energy > 0.2 && !still ? 0.45 + Math.abs(Math.sin(t * 4 + i * 1.3)) * 0.8 : 0.5;
      bar.material.emissiveIntensity = 0.4 + this.energy * 1.6;
    });
  }
}
