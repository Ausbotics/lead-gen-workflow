// What a robot does when you poke it. Each trick writes over the robot's pose; e fades it in and out.
const arms = (r) => [r.left, r.right];

export const TRICKS = {
  wave: { seconds: 2.2, lines: (name) => ['Hi, I am ' + name + '!', 'Hello there!'], pose(r, s, e) {
    r.right.shoulder.rotation.set(0, 0, 2.6 * e);
    r.right.elbow.rotation.set(0, 0, Math.sin(s * 11) * 0.5 * e);
    r.head.rotation.z = -0.16 * e;
  } },
  jump: { seconds: 1.9, lines: () => ['Boing! Boing!', 'Wheee!'], pose(r, s, e) {
    r.body.position.y += Math.abs(Math.sin(s * 5)) * 0.6 * e;
    r.body.rotation.y = Math.min(1, s / 1.8) * Math.PI * 2;
    arms(r).forEach((arm, i) => { arm.shoulder.rotation.set(0, 0, (i ? 2.4 : -2.4) * e); arm.elbow.rotation.x = 0; });
  } },
  dance: { seconds: 3.4, lines: () => ['Dance break!', 'This is my song!'], pose(r, s, e) {
    const beat = Math.sin(s * 8);
    r.body.rotation.z = beat * 0.15 * e;
    r.body.rotation.y = Math.sin(s * 4) * 0.5 * e;
    r.body.position.y += Math.abs(beat) * 0.1 * e;
    arms(r).forEach((arm, i) => {
      arm.shoulder.rotation.set((-1.4 + beat * (i ? 1 : -1)) * e, 0, (i ? 0.5 : -0.5) * e);
      arm.elbow.rotation.x = -1.0 * e;
    });
    r.legs.forEach((leg, i) => { leg.shoulder.rotation.x = Math.max(0, beat * (i ? 1 : -1)) * -0.7 * e; });
  } },
  giggle: { seconds: 1.9, lines: () => ['Hee hee, that tickles!', 'Ha ha, stop it!'], pose(r, s, e) {
    r.body.rotation.z = Math.sin(s * 30) * 0.05 * e;
    r.head.rotation.x = 0.25 * e;
    arms(r).forEach((arm, i) => { arm.shoulder.rotation.set(-0.6 * e, 0, (i ? -0.35 : 0.35) * e); arm.elbow.rotation.x = -1.6 * e; });
    r.squint = 0.3;
  } },
  salute: { seconds: 1.8, lines: () => ['Yes, boss!', 'Reporting for duty!'], pose(r, s, e) {
    r.right.shoulder.rotation.set(-1.5 * e, 0, 0.9 * e);
    r.right.elbow.rotation.x = -2.1 * e;
    r.body.position.y += 0.03 * e;
  } },
  topple: { seconds: 3.2, lines: () => ['Whoa, too many pokes!', 'I need a lie down.'], pose(r, s, e) {
    r.body.rotation.x = -1.35 * e;
    r.body.position.y += 0.3 * e;
    arms(r).forEach((arm, i) => arm.shoulder.rotation.set(0, 0, (i ? 1.3 : -1.3) * e));
    r.legs.forEach((leg, i) => { leg.shoulder.rotation.x = Math.sin(s * 9 + i * Math.PI) * 0.4 * e; });
    r.squint = 0.12;
  } },
};

const FUN = ['wave', 'giggle', 'jump', 'dance', 'salute'];
const any = (list) => list[Math.floor(Math.random() * list.length)];

// Chooses the next trick: a wave first, then a surprise, and a fall if you keep poking.
export class Pokes {
  constructor() { this.past = new Map(); }

  next(agent, name, now = performance.now()) {
    const past = this.past.get(agent) || { times: [], last: null };
    this.past.set(agent, past);
    past.times = [...past.times.filter((time) => now - time < 4000), now];
    let trick = past.last ? any(FUN.filter((item) => item !== past.last)) : 'wave';
    if (past.times.length >= 5) { trick = 'topple'; past.times = []; }
    past.last = trick;
    return { trick, line: any(TRICKS[trick].lines(name)) };
  }
}
