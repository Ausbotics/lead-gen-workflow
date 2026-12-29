// The room: robots at their desks, and one card per lead that moves from desk to desk.
import * as THREE from "three";
import { OrbitControls } from "/static/vendor/three/OrbitControls.js";
import { Atmosphere } from "./atmosphere.js";
import { Cat } from "./cat.js";
import { Desk, ResultTray } from "./furniture.js";
import { Lighting, lamps } from "./lighting.js";
import { Robot } from "./robot.js";
import { Surroundings } from "./room.js";
import { matte, picture } from "./shapes.js";
import { AGENTS, TRAYS } from "./state.js";

const DESKS = Object.fromEntries(
  AGENTS.map((agent, i) => [agent, -5.7 + i * 3.15]),
);
const TRAY_X = 6.85;
const trayAt = (i) => ({ y: 1.25 - i * 0.4, z: -2.3 + i * 1.4 });
const CENTER = [0.65, 1.55, -0.3];
const LYING = -1.0,
  UPRIGHT = -0.16;

export class Room {
  constructor(holder) {
    this.holder = holder;
    this.motion = matchMedia("(prefers-reduced-motion: reduce)");
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute(
      "aria-label",
      "Four robots at desks, passing lead cards along. The same steps and results are listed as text.",
    );
    holder.append(this.canvas);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 2, 0.1, 120);
    this.cards = new Map();
    this.robots = new Map();
    this.desks = new Map();
    this.trays = new Map();
    this.atmosphere = new Atmosphere();
    this.lighting = new Lighting(this.scene, this.renderer);
    this.furnish();
    if (matchMedia("(pointer: fine)").matches) this.controls();
    new ResizeObserver(() => this.fit()).observe(holder);
    this.fit();
    this.timer = new THREE.Timer();
    this.onframe = () => {};
    this.renderer.setAnimationLoop(() => this.frame());
  }

  furnish() {
    this.surroundings = new Surroundings(this.scene);
    this.cat = new Cat(this.scene);
    for (const agent of AGENTS) {
      this.desks.set(agent, new Desk(this.scene, agent, DESKS[agent]));
      const robot = new Robot(agent, DESKS[agent]);
      this.scene.add(robot.group);
      this.robots.set(agent, robot);
    }
    TRAYS.forEach(([status, , color], i) => {
      const { y, z } = trayAt(i);
      this.trays.set(
        status,
        new ResultTray(this.scene, status, color, TRAY_X, y, z),
      );
    });
  }

  controls() {
    this.orbit = new OrbitControls(this.camera, this.canvas);
    Object.assign(this.orbit, {
      enableZoom: false,
      enablePan: false,
      enableDamping: true,
      minPolarAngle: 1.0,
      maxPolarAngle: 1.38,
      minAzimuthAngle: -0.36,
      maxAzimuthAngle: 0.36,
    });
    this.orbit.target.set(...CENTER);
  }

  fit() {
    const width = this.holder.clientWidth,
      height = this.holder.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    const target = new THREE.Vector3(...CENTER);
    const slope = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const distance = Math.max(
      16.4 / (2 * slope * this.camera.aspect) + 3.2,
      5.9 / (2 * slope) + 2.6,
    );
    this.camera.position
      .copy(target)
      .addScaledVector(new THREE.Vector3(0, 0.4, 1).normalize(), distance);
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();
    this.orbit?.update();
  }

  name(agent, name) {
    this.desks.get(agent).label(name);
  }

  show(state) {
    for (const agent of AGENTS)
      this.robots.get(agent).busy = state.busy.get(agent).size > 0;
    const slots = new Map();
    for (const [id, card] of this.cards)
      if (!state.leads.has(id)) this.removeCard(id, card);
    for (const lead of state.leads.values()) {
      const card = this.cards.get(lead.id) || this.addCard(lead);
      const key = lead.place + (lead.active ? "*" : "");
      const slot = slots.get(key) || 0;
      slots.set(key, slot + 1);
      this.aim(card, lead, slot);
    }
  }

  aim(card, lead, slot) {
    const goal = new THREE.Vector3();
    card.upright = lead.active;
    const tray = TRAYS.findIndex(([status]) => status === lead.place);
    if (lead.active)
      goal.set(
        DESKS[lead.place] + 0.12 + (slot % 4) * 0.34,
        1.4 + Math.floor(slot / 4) * 0.62,
        0.62 + (slot % 4) * 0.055,
      ); // beside the screen
    else if (tray >= 0) {
      const { y, z } = trayAt(tray);
      goal.set(
        TRAY_X - 0.6 + (slot % 3) * 0.6,
        y + 0.32 + Math.floor(slot / 6) * 0.06,
        z - 0.22 + (Math.floor(slot / 3) % 2) * 0.46,
      );
    } else
      goal.set(
        (DESKS[lead.place] ?? DESKS.research) - 1.0 + (slot % 5) * 0.5,
        0.32 + Math.floor(slot / 10) * 0.06,
        2.0 + (Math.floor(slot / 5) % 2) * 0.52,
      );
    if (goal.distanceToSquared(card.goal) < 1e-6) return;
    card.from.copy(card.mesh.position);
    card.goal.copy(goal);
    card.travel = 0;
  }

  addCard(lead) {
    const face = picture(192, 224, (pen, w, h) => {
      pen.fillStyle = "#FFFFFF";
      pen.fillRect(0, 0, w, h);
      pen.fillStyle = "#4796F6";
      pen.fillRect(0, 0, w, 34);
      pen.fillStyle = "#171717";
      pen.font = "600 92px Manrope, sans-serif";
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      const words = (lead.name || "?").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      pen.fillText(
        words
          .slice(0, 2)
          .map((word) => word[0])
          .join("")
          .toUpperCase(),
        w / 2,
        118,
      );
      pen.fillStyle = "#D4D4D4";
      pen.fillRect(34, 180, w - 68, 10);
    });
    face.redraw();
    const edge = matte("#8DBDFA"),
      front = matte("#FFFFFF", { map: face.texture });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.54, 0.045), [
      edge,
      edge,
      edge,
      edge,
      front,
      edge,
    ]);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.set(DESKS.discovery, 1.4, 0.5);
    mesh.rotation.x = LYING;
    mesh.userData.pick = { kind: "lead", id: lead.id };
    this.scene.add(mesh);
    const card = {
      mesh,
      edge,
      front,
      texture: face.texture,
      from: new THREE.Vector3(),
      goal: new THREE.Vector3(),
      travel: 1,
      upright: false,
      lift: 0,
    };
    this.cards.set(lead.id, card);
    return card;
  }

  removeCard(id, card) {
    this.scene.remove(card.mesh);
    card.mesh.geometry.dispose();
    for (const item of [card.edge, card.front, card.texture]) item.dispose();
    this.cards.delete(id);
  }

  // What is under this point? Cards win over the tray they lie in.
  pick(x, y) {
    const area = this.canvas.getBoundingClientRect();
    const point = new THREE.Vector2(
      ((x - area.left) / area.width) * 2 - 1,
      1 - ((y - area.top) / area.height) * 2,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(point, this.camera);
    const groups = [
      [...this.cards.values()].map((card) => card.mesh),
      [...this.trays.values(), ...this.robots.values(), this.cat].map(
        (item) => item.group,
      ),
    ];
    for (const group of groups) {
      let hit = ray.intersectObjects(group, true)[0]?.object;
      while (hit && !hit.userData.pick) hit = hit.parent;
      if (hit) return hit.userData.pick;
    }
    return null;
  }

  highlight(target) {
    this.target = target;
    for (const [status, tray] of this.trays)
      tray.hover = target?.kind === "tray" && target.id === status;
    for (const [agent, robot] of this.robots)
      robot.hover = target?.kind === "agent" && target.id === agent;
  }

  // Where a thing is on screen, in pixels from the corner of the scene.
  locate({ kind, id }) {
    const spot = new THREE.Vector3();
    if (kind === "lead" && this.cards.has(id))
      spot.copy(this.cards.get(id).goal);
    else if (id === "cat") spot.copy(this.cat.group.position).setY(1.05);
    else if (kind === "head")
      spot.copy(this.robots.get(id).group.position).setY(3.75);
    else if (kind === "agent")
      spot.copy(this.robots.get(id).group.position).setY(2.0);
    else {
      const { y, z } = trayAt(TRAYS.findIndex(([status]) => status === id));
      spot.set(TRAY_X + (kind === "label" ? 1.1 : 0), y + 0.15, z);
    }
    spot.project(this.camera);
    return {
      x: ((spot.x + 1) / 2) * this.holder.clientWidth,
      y: ((1 - spot.y) / 2) * this.holder.clientHeight,
    };
  }

  play(agent, trick) {
    this.robots.get(agent).play(trick);
  }

  ask(agent, asking) {
    this.robots.get(agent).asking = asking;
  }

  cheer() {
    for (const robot of this.robots.values()) robot.cheer = 2.4;
    this.cat.cheer();
  }

  frame() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1),
      t = this.timer.getElapsed(),
      still = this.motion.matches;
    const air = this.atmosphere.update(dt, still);
    this.lighting.apply(air, this.atmosphere.flash);
    for (const [agent, robot] of this.robots) {
      robot.update(t, dt, still);
      this.desks.get(agent).update(robot.energy, still ? 1 : t, lamps(air));
    }
    for (const [id, card] of this.cards) this.moveCard(id, card, t, dt, still);
    this.cat.update(t, dt, still);
    this.surroundings.update(t, still, air, this.atmosphere.flash);
    this.orbit?.update();
    this.renderer.render(this.scene, this.camera);
    this.onframe();
  }

  moveCard(id, card, t, dt, still) {
    const damp = (from, to, rate) =>
      still ? to : THREE.MathUtils.damp(from, to, rate, dt);
    card.travel = still ? 1 : Math.min(1, card.travel + dt / 0.75);
    const ease = 1 - (1 - card.travel) ** 3,
      hover = this.target?.kind === "lead" && this.target.id === id;
    card.lift = damp(card.lift, hover ? 1 : 0, 12);
    card.mesh.position.lerpVectors(card.from, card.goal, ease);
    card.mesh.position.y +=
      Math.sin(Math.PI * ease) * 1.1 * (card.travel < 1 ? 1 : 0) +
      card.lift * 0.16;
    if (card.upright && !still)
      card.mesh.position.y += Math.sin(t * 2.6 + card.goal.x * 3) * 0.03;
    card.mesh.rotation.x = damp(
      card.mesh.rotation.x,
      card.upright || hover ? UPRIGHT : LYING,
      8,
    );
    card.mesh.scale.setScalar(1 + card.lift * 0.18);
  }
}
