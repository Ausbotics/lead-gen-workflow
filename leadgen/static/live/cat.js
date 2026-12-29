// The office cat. It sleeps, stretches, wanders, washes, plays with a ball of yarn, and answers when you stroke it.
import * as THREE from "three";
import { add, ball, glow, matte, pill, rod, shade } from "./shapes.js";

const { damp, lerp } = THREE.MathUtils;
const HOME = [6.9, 3.55];
// Its day, over and over: what it does, for how long or where to, and how fast it goes.
const DAY = [
  { does: "sleep", seconds: 14 },
  { does: "stretch", seconds: 2.4 },
  { does: "walk", to: [4.4, 4.2], speed: 1.1 },
  { does: "wash", seconds: 4.5 },
  { does: "walk", to: "yarn", speed: 1.5 },
  { does: "bat", seconds: 1.3 },
  { does: "walk", to: "yarn", speed: 2.8 },
  { does: "bat", seconds: 1.3 },
  { does: "walk", to: [-4.9, 4.2], speed: 1.1 },
  { does: "sit", seconds: 5 },
  { does: "walk", to: [0.2, 4.25], speed: 1.2 },
  { does: "chase", seconds: 2.6 },
  { does: "wash", seconds: 3.5 },
  { does: "walk", to: HOME, speed: 1.3 },
];

export class Cat {
  constructor(scene) {
    Object.assign(this, {
      at: 0,
      spent: 0,
      lie: 1,
      sit: 0,
      bow: 0,
      hop: 0,
      love: 0,
      phase: 0,
      heading: -0.6,
    });
    this.nest(scene);
    this.group = new THREE.Group();
    this.group.userData.pick = { kind: "cat", id: "cat" };
    this.group.position.set(HOME[0], 0, HOME[1]);
    this.group.scale.setScalar(1.15);
    scene.add(this.group);
    shade(this.group, 0, 0, 1, 1.4, 0.35);
    this.build();
    this.yarn = this.wool(scene);
  }

  nest(scene) {
    add(
      scene,
      rod(0.78, 0.14, 0.84, 44),
      matte("#D4D4D4", { roughness: 1 }),
      HOME[0],
      0.07,
      HOME[1],
    );
    const edge = add(
      scene,
      new THREE.TorusGeometry(0.76, 0.12, 14, 48),
      matte("#3E8FF5", { roughness: 1 }),
      HOME[0],
      0.15,
      HOME[1],
    );
    edge.rotation.x = Math.PI / 2;
  }

  wool(scene) {
    const yarn = new THREE.Group(),
      red = matte("#C2542D", { roughness: 0.9 }),
      light = matte("#DC7F55");
    add(yarn, ball(0.17), red);
    for (let i = 0; i < 7; i++)
      add(
        yarn,
        new THREE.TorusGeometry(0.168, 0.013, 6, 30),
        light,
      ).rotation.set(i * 0.9, i * 1.7, 0);
    yarn.position.set(1.6, 0.18, 4.35);
    yarn.userData.speed = 0;
    scene.add(yarn);
    return yarn;
  }

  build() {
    // faces +z
    const fur = matte("#E0A15E", { roughness: 0.95 }),
      pale = matte("#F8E6CC", { roughness: 0.95 }),
      stripe = matte("#BC7838"),
      dark = matte("#4A2E1B");
    const body = (this.body = new THREE.Group());
    this.group.add(body);
    const trunk = (this.trunk = add(body, pill(0.2, 0.42), fur));
    trunk.rotation.x = Math.PI / 2;
    add(body, ball(0.17), pale, 0, -0.06, 0.2).scale.set(0.9, 0.8, 1.1);
    for (let i = 0; i < 4; i++)
      add(
        body,
        new THREE.TorusGeometry(0.198, 0.017, 8, 24, Math.PI),
        stripe,
        0,
        0.005,
        -0.22 + i * 0.13,
      );

    const head = (this.head = new THREE.Group());
    add(head, ball(0.2), fur).scale.set(1.1, 0.92, 0.95);
    add(head, ball(0.09), pale, 0, -0.055, 0.14).scale.set(1.25, 0.8, 1);
    add(head, ball(0.023), matte("#D9806A"), 0, -0.02, 0.225);
    this.ears = [-1, 1].map((side) => {
      const ear = add(
        head,
        new THREE.ConeGeometry(0.078, 0.16, 4),
        fur,
        side * 0.12,
        0.2,
        -0.01,
      );
      add(
        ear,
        new THREE.ConeGeometry(0.042, 0.09, 4),
        matte("#EFB7A0"),
        0,
        -0.015,
        0.032,
      );
      ear.rotation.z = side * -0.22;
      return ear;
    });
    this.eyes = [-1, 1].map((side) => {
      const eye = add(
        head,
        ball(0.034),
        glow("#7FD08A", 0.5),
        side * 0.083,
        0.035,
        0.168,
      );
      add(eye, ball(0.018), dark, 0, 0, 0.024);
      return eye;
    });
    for (const side of [-1, 1])
      for (const tilt of [-0.15, 0.12]) {
        const whisker = add(
          head,
          rod(0.003, 0.2, 0.003, 5),
          pale,
          side * 0.17,
          -0.05 + tilt * 0.12,
          0.17,
        );
        whisker.rotation.z = Math.PI / 2 + tilt * side;
      }
    body.add(head);

    this.legs = [
      [-0.11, 0.22],
      [0.11, 0.22],
      [-0.11, -0.22],
      [0.11, -0.22],
    ].map(([x, z]) => {
      const leg = new THREE.Group();
      add(leg, pill(0.055, 0.2), fur, 0, -0.14, 0);
      add(leg, ball(0.064), pale, 0, -0.27, 0.025).scale.set(1, 0.7, 1.25);
      leg.position.set(x, 0, z);
      this.group.add(leg);
      return leg;
    });
    this.tail = [];
    let parent = body;
    for (let i = 0; i < 7; i++) {
      const link = new THREE.Group();
      link.position.set(0, i ? 0 : 0.06, i ? -0.1 : -0.36);
      add(
        link,
        pill(0.045 - i * 0.002, 0.08),
        i > 4 ? pale : i % 2 ? stripe : fur,
        0,
        0,
        -0.05,
      ).rotation.x = Math.PI / 2;
      parent.add(link);
      parent = link;
      this.tail.push(link);
    }
  }

  // You stroked it. Returns whether that woke it up.
  stroke() {
    const woke = DAY[this.at].does === "sleep";
    this.love = 2.6;
    if (woke) this.next();
    else this.hop = 0.5;
    return woke;
  }

  cheer() {
    if (DAY[this.at].does === "sleep") this.next();
    this.hop = 1.5;
  }

  next() {
    this.at = (this.at + 1) % DAY.length;
    this.spent = 0;
  }

  update(t, dt, still) {
    if (still) {
      this.pose(0, 1, "sleep", 1);
      return;
    }
    const now = DAY[this.at];
    this.spent += dt;
    let pace = 0;
    if (now.does === "walk") pace = this.walk(now, dt);
    else if (this.spent >= now.seconds) this.next();
    if (now.does === "chase") {
      // after its own tail
      this.heading += dt * 7;
      pace = 1.8;
    }
    if (now.does === "bat" && this.spent > 0.45 && !this.batted) {
      this.batted = true;
      this.yarn.userData.speed = this.yarn.position.x > 0 ? -3.4 : 3.4;
    }
    if (now.does !== "bat") this.batted = false;
    this.roll(dt);
    this.phase += pace * dt * 7.5;
    this.lie = damp(this.lie, now.does === "sleep" ? 1 : 0, 3.5, dt);
    this.sit = damp(
      this.sit,
      ["wash", "sit", "bat"].includes(now.does) ? 1 : 0,
      5,
      dt,
    );
    this.bow = damp(
      this.bow,
      now.does === "stretch"
        ? Math.sin(Math.min(1, this.spent / 2.2) * Math.PI)
        : 0,
      9,
      dt,
    );
    this.hop = Math.max(0, this.hop - dt);
    this.love = Math.max(0, this.love - dt);
    this.pose(t, dt, now.does, Math.min(1, pace));
  }

  walk(now, dt) {
    const place = this.group.position,
      yarn = this.yarn.position;
    const goal =
      now.to === "yarn"
        ? [yarn.x + (place.x > yarn.x ? 0.52 : -0.52), yarn.z]
        : now.to;
    const dx = goal[0] - place.x,
      dz = goal[1] - place.z,
      far = Math.hypot(dx, dz);
    if (far < 0.05) {
      if (now.to === "yarn")
        this.heading = place.x > yarn.x ? -Math.PI / 2 : Math.PI / 2;
      else if (now.to === HOME) this.heading = -0.6;
      else this.heading = 0.15; // looks at you
      this.next();
      return 0;
    }
    const step = Math.min(far, now.speed * dt);
    place.x += (dx / far) * step;
    place.z += (dz / far) * step;
    this.heading = Math.atan2(dx, dz);
    return now.speed;
  }

  roll(dt) {
    const { position, rotation, userData } = this.yarn;
    if (Math.abs(userData.speed) < 0.02) return;
    position.x = Math.max(-4, Math.min(4, position.x + userData.speed * dt));
    rotation.z -= (userData.speed * dt) / 0.17;
    userData.speed = damp(userData.speed, 0, 1.5, dt);
  }

  pose(t, dt, does, pace) {
    const { lie, sit, bow, phase } = this,
      stand = 1 - Math.max(lie, sit);
    const turn = Math.atan2(
      Math.sin(this.heading - this.group.rotation.y),
      Math.cos(this.heading - this.group.rotation.y),
    );
    this.group.rotation.y += turn * Math.min(1, dt * 8);
    const onBed = Math.max(
      0,
      1 -
        Math.hypot(
          this.group.position.x - HOME[0],
          this.group.position.z - HOME[1],
        ) /
          0.8,
    );
    this.group.position.y =
      Math.min(1, onBed * 2.5) * 0.14 +
      (this.hop ? Math.abs(Math.sin(this.hop * Math.PI * 2)) * 0.45 : 0);

    const high =
      0.46 - lie * 0.25 - sit * 0.05 + Math.abs(Math.sin(phase)) * 0.02 * pace;
    this.body.position.y = high;
    this.body.rotation.x = -sit * 0.72 + bow * 0.42;
    this.trunk.scale.setScalar(
      1 + lie * 0.1 + Math.sin(t * (1.6 + stand)) * 0.018,
    );
    this.head.position.set(
      lie * -0.12,
      lerp(0.2, 0.02, lie) + sit * 0.02,
      lerp(0.42, 0.36, lie) - sit * 0.02,
    );
    this.head.rotation.set(
      lie * 0.25 + sit * 0.72 - bow * 0.6,
      lie * -0.45 + Math.sin(t * 0.7) * 0.35 * sit,
      lie * 0.3,
    );

    this.legs.forEach((leg, i) => {
      const front = i < 2,
        swing =
          Math.sin(phase + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.55 * pace;
      leg.position.y =
        high - 0.1 + (front ? sit * 0.13 - bow * 0.14 : -sit * 0.1);
      leg.position.z =
        (front ? 0.22 : -0.22) + (front ? -sit * 0.04 + bow * 0.12 : sit * 0.1);
      leg.scale.y =
        lerp(1, front ? 1.18 : 0.55, sit) *
        lerp(1, 0.32, lie) *
        (front ? 1 - bow * 0.25 : 1);
      leg.rotation.set(swing - (front ? lie * 0.9 + bow * 0.95 : 0), 0, 0);
    });
    const paw = this.legs[1];
    if (does === "wash") {
      // licks a paw and wipes its face
      const rub = Math.sin(t * 7) * 0.22;
      paw.rotation.x = (-2.35 + rub) * sit;
      paw.rotation.z = -0.35 * sit;
      this.head.rotation.x += (0.28 + rub * 0.5) * sit;
      this.head.rotation.y = 0.25 * sit;
    } else if (does === "bat")
      paw.rotation.x =
        -Math.max(0, Math.sin(Math.min(1, this.spent / 0.8) * Math.PI)) * 1.7;

    const wag = this.love ? 9 : does === "sleep" ? 0.6 : 2.4;
    this.tail.forEach((link, i) => {
      const up = i ? 0.2 : 0.75;
      link.rotation.set(
        up * stand + (i ? 0 : -sit * 0.6) + bow * 0.12,
        lerp(Math.sin(t * wag - i * 0.6) * 0.17, 0.52, lie),
        0,
      );
    });
    const shut =
      does === "sleep" ? 0.1 : this.love ? 0.25 : t % 4.3 < 0.12 ? 0.1 : 1;
    for (const eye of this.eyes) eye.scale.y = shut;
    this.ears.forEach((ear, i) => {
      ear.rotation.x = Math.max(0, Math.sin(t * 1.1 + i * 2.6) - 0.93) * 4;
    });
  }
}
