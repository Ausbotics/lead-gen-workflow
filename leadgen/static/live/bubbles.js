// Speech bubbles above the robots.
export class Bubbles {
  constructor(scene, room) {
    Object.assign(this, { scene, room, open: new Map() });
  }

  // seconds = 0 keeps the bubble until hide() is called.
  say(agent, line, seconds = 2.8) {
    this.hide(agent);
    const box = document.createElement('div');
    box.className = 'bubble';
    box.textContent = line;
    this.scene.append(box);
    this.open.set(agent, box);
    if (seconds) setTimeout(() => { if (this.open.get(agent) === box) this.hide(agent); }, seconds * 1000);
  }

  hide(agent) {
    this.open.get(agent)?.remove();
    this.open.delete(agent);
  }

  follow() {
    const width = this.scene.clientWidth;
    for (const [agent, box] of this.open) {
      const { x, y } = this.room.locate({ kind: 'head', id: agent }), half = box.offsetWidth / 2;
      box.style.translate = Math.max(6, Math.min(x - half, width - half * 2 - 6)) + 'px ' + Math.max(6, y - box.offsetHeight - 10) + 'px';
    }
  }
}
