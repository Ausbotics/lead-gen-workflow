// Polls for new steps, plays them in order, and keeps the page and the room in step.
import { Bubbles } from './bubbles.js';
import { Names } from './names.js';
import { Peek } from './peek.js';
import { Sounds } from './sounds.js';
import { Speaker } from './speaker.js';
import { AGENTS, RunState } from './state.js';
import { Pokes } from './tricks.js';
import { Voice } from './voice.js';

const page = document.querySelector('[data-live]');
const status = document.querySelector('[data-status]');
const feed = document.querySelector('[data-feed]');
const empty = document.querySelector('[data-empty]');
const replay = document.querySelector('[data-replay]');
const WORKING = ['queued', 'running'];
const FEED_LIMIT = 80;

const state = new RunState();
let room = null, run = page.dataset.follow, last = 0, history = [], playing = 0, wasWorking = false;

try {
  await document.fonts.load('600 20px Manrope'); // the cards are drawn with the page's font
  const { Room } = await import('./scene.js');
  room = new Room(page.querySelector('[data-stage]'));
  page.querySelector('[data-loading]').remove();
} catch (error) {
  console.warn('3D view unavailable', error);
  page.querySelector('[data-stage]').textContent = 'This browser cannot show the 3D view. The steps below still update.';
}

const names = new Names(page, (agent) => {
  room?.name(agent, names.of(agent));
  for (const who of feed.querySelectorAll('[data-by="' + agent + '"]')) who.textContent = names.of(agent);
});
for (const agent of AGENTS) room?.name(agent, names.of(agent));

// Lead details are fetched when first needed, and again once the run has moved on.
let details = { key: null, data: Promise.resolve({}) };
function loadDetails() {
  const key = run + ':' + last;
  if (run && details.key !== key) {
    const before = details.data;
    details = { key, data: fetch('/api/leads?run=' + encodeURIComponent(run)).then((reply) => reply.ok ? reply.json() : before).catch(() => before) };
  }
  return details.data;
}
const bubbles = room && new Bubbles(page.querySelector('[data-scene]'), room);
const speaker = new Speaker(document.querySelector('[data-sound]'));
const voice = new Voice(speaker), sounds = new Sounds(speaker);
// Time of day and weather outside the window: your choice is remembered in this browser.
const sky = Object.fromEntries(['time', 'weather'].map((name) => [name, document.querySelector('[data-sky="' + name + '"]')]));
if (room) {
  room.atmosphere.onweather = (weather) => sounds.weather(weather);
  room.atmosphere.onthunder = () => setTimeout(() => sounds.play('thunder'), 900);
  const choose = () => room.atmosphere.choose(sky.time.value, sky.weather.value);
  for (const [name, list] of Object.entries(sky)) {
    const saved = localStorage.getItem('agent-' + name);
    if ([...list.options].some((option) => option.value === saved)) list.value = saved;
    list.addEventListener('change', () => { localStorage.setItem('agent-' + name, list.value); choose(); });
  }
  choose();
} else for (const list of Object.values(sky)) list.hidden = true;

const pokes = new Pokes();
function poke(agent) {
  const { trick, line } = pokes.next(agent, names.of(agent));
  room?.play(agent, trick);
  bubbles?.say(agent, line);
  voice.say(agent, line);
}
for (const card of page.querySelectorAll('[data-agent]')) card.querySelector('[data-poke]').addEventListener('click', () => poke(card.dataset.agent));

function stroke() {
  const woke = room.cat.stroke();
  bubbles.say('cat', woke ? 'Meow?' : 'Purrr', 2.2);
  if (speaker.on) speaker.context.resume().then(() => sounds.play(woke ? 'meow' : 'purr'));
}

// Discovery makes the first paid request, so it is the one that puts its hand up.
let asked = null;
function ask(credits) {
  if (credits === asked) return;
  asked = credits;
  room?.ask('discovery', credits != null);
  if (credits != null) bubbles?.say('discovery', 'May I spend up to ' + credits + ' credits?', 0);
  else bubbles?.hide('discovery');
}

const peek = new Peek(page.querySelector('[data-scene]'), room, {
  state, details: loadDetails, nameOf: (agent) => names.of(agent), roleOf: (agent) => names.role(agent), rename: (agent) => names.edit(agent), poke, stroke,
});
if (room) room.onframe = () => { peek.follow(); bubbles.follow(); };

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

function addToFeed(step) {
  const item = document.createElement('li');
  const time = document.createElement('time');
  time.textContent = new Date(step.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const who = document.createElement('b');
  who.dataset.by = step.agent;
  who.textContent = names.of(step.agent);
  const what = document.createElement('span');
  what.textContent = (step.lead && step.state !== 'found' ? step.lead + ': ' : '') + step.detail;
  item.append(time, who, what);
  item.className = step.state;
  feed.prepend(item);
  while (feed.children.length > FEED_LIMIT) feed.lastChild.remove();
}

function draw() {
  for (const agent of AGENTS) {
    const card = page.querySelector('[data-agent="' + agent + '"]');
    const busy = [...state.busy.get(agent).values()];
    const now = card.querySelector('[data-now]');
    const more = busy.length > 1 ? ' and ' + (busy.length - 1) + ' more' : '';
    now.textContent = busy.length ? (busy[0].lead ? busy[0].lead + more + '. ' : '') + busy[0].detail : now.dataset.idle;
    card.classList.toggle('busy', busy.length > 0);
    card.querySelector('[data-done]').textContent = state.done.get(agent);
  }
  sounds.working(AGENTS.findLast((agent) => state.busy.get(agent).size) ?? null);
  empty.hidden = feed.children.length > 0;
  room?.show(state);
  peek.refresh();
}

function clear() {
  state.reset();
  feed.replaceChildren();
}

function play(step) {
  state.apply(step);
  addToFeed(step);
}

function finish(label, name) {
  if (wasWorking) sounds.end(name);
  state.settle();
  draw();
  status.textContent = label;
  replay.hidden = !history.length;
  if (name === 'complete' && wasWorking) room?.cheer();
  wasWorking = false;
  if (!history.length) empty.textContent = name === 'needs_approval' ? 'This run is waiting for you to approve its credits.'
    : name ? 'This run has no recorded steps. Start a new search to watch the agents.' : 'Start a search to watch the agents.';
}

// Live steps arrive in bursts, so they are spaced out a little. Joining late shows the current position at once.
async function show(steps, turn, spaced) {
  for (const step of steps) {
    if (turn !== playing) return false;
    play(step);
    if (spaced) sounds.step(step);
    if (spaced && steps.length < 40) { draw(); await wait(step.state === 'found' ? 90 : 220); }
  }
  draw();
  return turn === playing;
}

async function poll() {
  const turn = ++playing;
  let joined = false;
  while (turn === playing) {
    let pause = 1000;
    try {
      const reply = await fetch('/api/live?' + new URLSearchParams({ run, after: last }));
      if (!reply.ok) throw new Error('HTTP ' + reply.status);
      const news = await reply.json();
      if (turn !== playing) return;
      if (news.run) run = news.run;
      ask(news.approval);
      for (const count of document.querySelectorAll('[data-count]')) {
        count.textContent = count.dataset.count === 'all' ? Object.values(news.counts).reduce((a, b) => a + b, 0) : news.counts[count.dataset.count] || 0;
      }
      const working = WORKING.includes(news.status);
      if (working) { status.textContent = news.label; replay.hidden = true; }
      if (news.steps.length) {
        last = news.steps.at(-1).id;
        history.push(...news.steps);
        if (!(await show(news.steps, turn, joined))) return;
      }
      joined = true;
      if (working) wasWorking = true;
      else {
        finish(news.label, news.status);
        if (await newerRun(turn)) { joined = false; continue; }
        pause = 3000;
      }
    } catch (error) {
      console.warn(error);
      status.textContent = 'Connection lost. Trying again';
      pause = 3000;
    }
    await wait(pause);
  }
}

// Once this run is over, move to the next one as soon as it starts.
async function newerRun(turn) {
  const reply = await fetch('/api/live?after=' + Number.MAX_SAFE_INTEGER);
  const latest = await reply.json();
  if (turn !== playing || !latest.run || latest.run === run || !WORKING.includes(latest.status)) return false;
  run = latest.run;
  last = 0;
  history = [];
  clear();
  window.history.replaceState(null, '', '/live?run=' + run);
  return true;
}

replay.addEventListener('click', async () => {
  const turn = ++playing;
  replay.hidden = true;
  status.textContent = 'Replay';
  clear();
  draw();
  for (let i = 0; i < history.length; i++) {
    if (turn !== playing) return;
    play(history[i]);
    sounds.step(history[i]);
    draw();
    const gap = i + 1 < history.length ? new Date(history[i + 1].at) - new Date(history[i].at) : 0;
    await wait(Math.min(1500, Math.max(110, gap)));
  }
  sounds.end('complete');
  room?.cheer();
  poll();
});

draw();
poll();
