// The details box: what you see when you point at, tap or tab to a card, a tray or a robot.
import { TRAYS } from './state.js';

function el(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}

const people = (count) => count == null ? 'team size unknown' : count + ' staff';

function drawing(path) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  line.setAttribute('d', path);
  svg.append(line);
  return svg;
}

export class Peek {
  // facts: { state, details(), nameOf(agent), roleOf(agent), rename(agent), poke(agent), stroke() }
  constructor(scene, room, facts) {
    Object.assign(this, { scene, room, facts, target: null, pinned: false });
    this.box = scene.querySelector('[data-peek]');
    this.labels = new Map(TRAYS.map(([status, label]) => [status, this.addLabel(status, label)]));
    if (room) this.watchCanvas();
    this.box.addEventListener('pointerenter', () => clearTimeout(this.closing));
    this.box.addEventListener('pointerleave', () => this.closeSoon());
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') this.close(); });
    document.addEventListener('pointerdown', (event) => { if (!scene.contains(event.target)) this.close(); });
  }

  addLabel(status, label) {
    const button = el('button', null, 'tray');
    button.append(label);
    button.type = 'button';
    button.setAttribute('aria-expanded', 'false');
    button.append(el('b', '0'));
    const target = { kind: 'tray', id: status };
    button.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') this.open(target); });
    button.addEventListener('pointerleave', () => this.closeSoon());
    button.addEventListener('click', () => this.open(target, true));
    this.scene.querySelector('[data-trays]').append(button);
    return button;
  }

  watchCanvas() {
    const canvas = this.room.canvas;
    let start = null;
    canvas.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' || event.buttons) return;
      const target = this.room.pick(event.clientX, event.clientY);
      canvas.style.cursor = target ? 'pointer' : 'grab';
      const quiet = target?.kind === 'agent' && target.id === this.quiet; // just poked, so leave room for its speech
      if (!quiet) this.quiet = null;
      if (target && !quiet && target.kind !== 'cat') this.open(target);
      else this.closeSoon();
    });
    canvas.addEventListener('pointerleave', () => this.closeSoon());
    canvas.addEventListener('pointerdown', (event) => { start = [event.clientX, event.clientY]; });
    canvas.addEventListener('click', (event) => {
      if (start && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 6) return; // that was a drag
      const target = this.room.pick(event.clientX, event.clientY);
      if (target?.kind === 'agent') { this.close(); this.quiet = target.id; this.facts.poke(target.id); }
      else if (target?.kind === 'cat') { this.close(); this.facts.stroke(); }
      else if (target) this.open(target, true);
      else this.close();
    });
  }

  open(target, pin = false) {
    clearTimeout(this.closing);
    const same = this.target?.kind === target.kind && this.target.id === target.id;
    if (this.pinned && !pin && !same) return; // a clicked box stays until you click elsewhere
    this.pinned = pin || (same && this.pinned);
    if (same) return;
    this.target = target;
    this.room?.highlight(target);
    this.render();
  }

  closeSoon() {
    clearTimeout(this.closing);
    if (!this.pinned) this.closing = setTimeout(() => this.close(), 280);
  }

  close() {
    clearTimeout(this.closing);
    if (this.target?.kind === 'tray' && this.box.contains(document.activeElement)) this.labels.get(this.target.id).focus();
    this.target = null;
    this.pinned = false;
    this.box.hidden = true;
    this.room?.highlight(null);
    for (const label of this.labels.values()) label.setAttribute('aria-expanded', 'false');
  }

  // Called whenever the run moves on, so counts and an open box stay current.
  refresh() {
    for (const [status, label] of this.labels) label.querySelector('b').textContent = this.inTray(status).length;
    if (this.target) this.render();
  }

  inTray(status) { return [...this.facts.state.leads.values()].filter((lead) => lead.place === status); }

  async render() {
    const target = this.target;
    const known = await this.facts.details();
    if (this.target !== target) return;
    const lead = target.kind === 'lead' && this.facts.state.leads.get(target.id);
    if (target.kind === 'lead' && !lead) return this.close();
    const parts = lead ? this.lead(lead, known[lead.id]) : target.kind === 'tray' ? this.tray(target.id, known) : this.agent(target.id);
    const focused = this.box.contains(document.activeElement);
    if (!focused) {
      const read = this.shown === target ? this.box.scrollTop : 0;
      this.box.replaceChildren(this.head(parts.shift()), ...parts);
      this.shown = target;
      this.box.hidden = false;
      this.box.scrollTop = read;
    }
    this.box.hidden = false;
    for (const [status, label] of this.labels) label.setAttribute('aria-expanded', String(target.kind === 'tray' && target.id === status));
    this.place();
  }

  head(heading) {
    const head = el('div', null, 'head'), button = el('button', null, 'icon');
    button.type = 'button';
    button.setAttribute('aria-label', 'Close details');
    button.append(drawing('M5.5 5.5l9 9m0-9l-9 9'));
    button.addEventListener('click', () => this.close());
    head.append(heading, button);
    return head;
  }

  lead(lead, more = {}) {
    const tray = TRAYS.find(([status]) => status === lead.place);
    const parts = [el('h3', lead.name)];
    if (more.city || more.country) parts.push(el('p', [more.city, more.country].filter(Boolean).join(', ') + ', ' + people(more.employees), 'src'));
    if (!tray) {
      parts.push(el('p', (lead.active ? this.facts.nameOf(lead.place) + ' is working on this now.' : 'Waiting for ' + this.facts.nameOf(lead.place) + '.')));
    } else {
      const line = el('p', null, 'verdict');
      line.append(el('span', tray[1], 'status ' + lead.place), el('b', more.score == null ? 'No score' : more.score + ' of 100'));
      parts.push(line);
      if (more.score != null) {
        const meter = el('div', null, 'meter'), bar = el('i');
        meter.setAttribute('aria-hidden', 'true');
        bar.style.width = more.score + '%';
        meter.style.setProperty('--mark', more.threshold + '%');
        meter.append(bar);
        parts.push(meter);
      }
      if (more.why) parts.push(el('p', more.why));
      const list = el('dl');
      const row = (name, value) => { if (value) list.append(el('dt', name), el('dd', value)); };
      row('Contact', [more.contact_name, more.contact_title].filter(Boolean).join(', '));
      row('Work email', more.email_status && more.email_status[0].toUpperCase() + more.email_status.slice(1));
      if (lead.place === 'qualified') row('Draft subject', more.subject);
      if (list.children.length) parts.push(list);
    }
    const link = el('a', lead.place === 'qualified' ? 'Open lead and draft' : 'Open lead', 'button quiet');
    link.href = '/leads/' + encodeURIComponent(lead.id);
    parts.push(link);
    return parts;
  }

  tray(status, known) {
    const leads = this.inTray(status).sort((a, b) => (known[b.id]?.score ?? 0) - (known[a.id]?.score ?? 0));
    const heading = el('h3', TRAYS.find(([key]) => key === status)[1] + ' ');
    heading.append(el('span', leads.length));
    if (!leads.length) return [heading, el('p', 'No leads here yet.')];
    const list = el('ul');
    for (const lead of leads) {
      const item = el('li'), link = el('a', lead.name), more = known[lead.id] || {};
      link.href = '/leads/' + encodeURIComponent(lead.id);
      item.append(link, el('b', more.score ?? '–'), el('p', more.why || ''));
      list.append(item);
    }
    return [heading, list];
  }

  agent(agent) {
    const { state, nameOf, roleOf, rename } = this.facts;
    const busy = [...state.busy.get(agent).values()], parts = [el('h3', nameOf(agent))];
    if (nameOf(agent) !== roleOf(agent)) parts.push(el('p', roleOf(agent), 'src'));
    if (busy.length) {
      const list = el('ul');
      for (const { lead, detail } of busy) {
        const item = el('li');
        if (lead) item.append(el('strong', lead));
        item.append(el('p', detail));
        list.append(item);
      }
      parts.push(list);
    } else parts.push(el('p', 'Waiting for work. ' + state.done.get(agent) + ' done in this run.'));
    const button = el('button', 'Rename', 'quiet');
    button.type = 'button';
    button.addEventListener('click', () => { this.close(); rename(agent); });
    parts.push(button);
    return parts;
  }

  place() {
    if (!this.room || !this.target || this.box.hidden) return;
    const spot = this.room.locate(this.target), gap = 46;
    const width = this.scene.clientWidth, height = this.scene.clientHeight;
    const right = spot.x + gap + this.box.offsetWidth < width - 8 && spot.x < width / 2;
    const x = right ? spot.x + gap : spot.x - gap - this.box.offsetWidth;
    const y = spot.y - this.box.offsetHeight / 2;
    this.box.style.left = Math.max(8, Math.min(x, width - this.box.offsetWidth - 8)) + 'px';
    this.box.style.top = Math.max(8, Math.min(y, height - this.box.offsetHeight - 8)) + 'px';
  }

  // Keeps the tray labels beside their trays as the view turns.
  follow() {
    for (const [status, label] of this.labels) {
      const { x, y } = this.room.locate({ kind: 'label', id: status });
      label.style.translate = Math.min(x, this.scene.clientWidth - label.offsetWidth - 6) + 'px ' + (y - label.offsetHeight / 2) + 'px';
    }
  }
}
