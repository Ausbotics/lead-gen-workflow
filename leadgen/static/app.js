// Live progress: update the counts, then reload once the run ends.
for (const box of document.querySelectorAll('[data-run]')) {
  const tick = async () => {
    try {
      const reply = await fetch('/api/runs/' + box.dataset.run);
      if (reply.ok) {
        const run = await reply.json();
        const line = box.querySelector('[data-progress]');
        if (line) line.textContent = run.researched + ' of ' + run.found + ' researched, ' + run.scored + ' scored, ' + run.drafted + ' drafted';
        for (const step of box.querySelectorAll('[data-step]')) {
          const key = step.dataset.step, count = run[key];
          step.querySelector('b').textContent = count;
          if (key !== 'drafted') step.querySelector('i').style.width = (key === 'found' ? (count ? 100 : 0) : 100 * count / (run.found || 1)) + '%';
        }
        const typing = document.activeElement && document.activeElement.matches('input, textarea, select');
        if (!['queued', 'running'].includes(run.status) && !typing) return location.reload();
      }
    } catch { /* the dashboard may be restarting; try again */ }
    setTimeout(tick, 2000);
  };
  setTimeout(tick, 2000);
}

const draft = document.querySelector('[data-draft]');
if (draft) {
  const state = draft.querySelector('[data-state]');
  let dirty = false;
  draft.addEventListener('input', () => { dirty = true; state.textContent = 'Unsaved changes'; });
  draft.addEventListener('submit', () => { dirty = false; });
  addEventListener('beforeunload', (event) => { if (dirty) event.preventDefault(); });
  draft.querySelector('[data-copy]').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(draft.subject.value + '\n\n' + draft.body.value);
      state.textContent = 'Copied';
    } catch { state.textContent = 'Copy failed. Select the text instead.'; }
  });
}

// A form is sent once. Its button shows that it is busy, and stays enabled so that its name and value are sent.
document.addEventListener('submit', (event) => {
  if (event.defaultPrevented) return;
  if (event.target.dataset.sent) { event.preventDefault(); return; }
  event.target.dataset.sent = 'yes';
  event.submitter?.setAttribute('aria-busy', 'true');
});
addEventListener('pageshow', () => { // Back may show this page again as it was left
  for (const form of document.querySelectorAll('form[data-sent]')) delete form.dataset.sent;
  for (const button of document.querySelectorAll('button[aria-busy]')) button.removeAttribute('aria-busy');
});

for (const time of document.querySelectorAll('time')) {
  time.textContent = new Date(time.dateTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

const search = document.querySelector('[data-search]');
if (search) {
  const rows = [...document.querySelectorAll('.leads tbody tr')];
  const filter = () => {
    const words = search.value.toLowerCase().split(/\s+/);
    for (const row of rows) row.hidden = !words.every((word) => row.textContent.toLowerCase().includes(word));
    document.querySelector('[data-none]').hidden = rows.some((row) => !row.hidden);
  };
  search.addEventListener('input', filter);
  filter(); // the browser may restore the text after Back
}

// Approval requests appear on every page. Nothing is spent until you press Approve.
const asks = document.querySelector('[data-asks]');
const alerts = document.querySelector('[data-alerts]');
const announced = new Set();

function askCard(ask) {
  const form = document.createElement('form');
  form.className = 'ask';
  form.method = 'post';
  form.action = '/runs/' + encodeURIComponent(ask.run_id) + '/credits';
  const title = document.createElement('h2'), reason = document.createElement('p'), amount = document.createElement('input'), row = document.createElement('div');
  title.textContent = 'A run needs your approval';
  reason.textContent = 'It may spend up to ' + ask.requested + ' credits' + (ask.spent ? ' in total, ' + ask.spent + ' already spent' : '') + '. ' + (ask.reason || '');
  amount.type = 'hidden';
  amount.name = 'credits';
  amount.value = ask.requested;
  row.className = 'row';
  for (const [value, text, style] of [['approve', 'Approve up to ' + ask.requested + ' credits', ''], ['decline', 'Decline', 'quiet']]) {
    const button = document.createElement('button');
    Object.assign(button, { name: 'decision', value, textContent: text, className: style });
    row.append(button);
  }
  form.append(title, reason, amount, row);
  return form;
}

let shown = '';
async function checkApprovals() {
  try {
    const reply = await fetch('/api/approvals');
    if (reply.ok) {
      const waiting = await reply.json(), key = JSON.stringify(waiting);
      if (key !== shown && !('quiet' in asks.dataset)) asks.replaceChildren(...waiting.map(askCard));
      shown = key;
      for (const ask of waiting) {
        const id = ask.run_id + ':' + ask.requested;
        if (!announced.has(id) && document.hidden && window.Notification?.permission === 'granted') {
          const note = new Notification('Approval needed', { body: 'A run may spend up to ' + ask.requested + ' credits.', tag: id });
          note.onclick = () => { window.focus(); note.close(); };
        }
        announced.add(id);
      }
    }
  } catch { /* try again on the next check */ }
  setTimeout(checkApprovals, 4000);
}
checkApprovals();

if (window.Notification?.permission === 'default') {
  alerts.hidden = false;
  alerts.addEventListener('click', async () => { alerts.hidden = (await Notification.requestPermission()) !== 'default'; });
}

// Dropdowns: a button and a list drawn over each select. The select stays in the form, holds the value and fires
// 'change'. Touch screens keep their own picker, which suits fingers better.
class Dropdown {
  static count = 0;

  constructor(select) {
    this.select = select;
    this.at = -1;
    this.typed = '';
    const id = 'options-' + ++Dropdown.count;
    const box = document.createElement('div'), button = this.button = document.createElement('button'), list = this.list = document.createElement('ul');
    const name = select.getAttribute('aria-label') || select.closest('label')?.firstChild.textContent.trim() || '';
    box.className = 'drop';
    button.type = 'button';
    button.innerHTML = '<span></span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>';
    for (const [key, value] of Object.entries({ role: 'combobox', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-controls': id })) button.setAttribute(key, value);
    this.name = name;
    Object.assign(list, { id, className: 'options', popover: 'manual' });
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', name);
    select.before(box);
    box.append(button, select);
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    document.body.append(list);

    // Scripts may set the value directly, so the label follows that too.
    const real = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    Object.defineProperty(select, 'value', { get: () => real.get.call(select), set: (value) => { real.set.call(select, value); this.label(); } });
    select.addEventListener('change', () => this.label());
    button.addEventListener('click', (event) => { event.preventDefault(); this.open ? this.close() : this.show(); });
    button.addEventListener('keydown', (event) => this.key(event));
    button.addEventListener('blur', () => this.close());
    list.addEventListener('pointerdown', (event) => event.preventDefault()); // keeps the focus on the button
    list.addEventListener('pointermove', (event) => { const item = event.target.closest('li'); if (item) this.mark([...list.children].indexOf(item), false); });
    list.addEventListener('click', (event) => { const item = event.target.closest('li'); if (item) this.choose([...list.children].indexOf(item)); });
    addEventListener('resize', () => this.close());
    addEventListener('scroll', (event) => { if (event.target !== list) this.close(); }, true);
    this.label();
  }

  get open() { return this.list.matches(':popover-open'); }

  label() {
    const text = this.select.selectedOptions[0]?.textContent || '';
    this.button.firstChild.textContent = text;
    this.button.setAttribute('aria-label', this.name + ': ' + text);
  }

  show() {
    this.list.replaceChildren(...[...this.select.options].map((option, i) => {
      const item = document.createElement('li');
      item.id = this.list.id + '-' + i;
      item.textContent = option.textContent;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(option.selected));
      if (option.disabled) item.setAttribute('aria-disabled', 'true');
      return item;
    }));
    this.list.showPopover();
    this.button.setAttribute('aria-expanded', 'true');
    const area = this.button.getBoundingClientRect(), style = this.list.style, below = innerHeight - area.bottom - 14, above = area.top - 14;
    const up = below < this.list.scrollHeight && above > below;
    style.minWidth = area.width + 'px';
    style.maxHeight = (up ? above : below) + 'px';
    style.left = Math.max(8, Math.min(area.left, innerWidth - this.list.offsetWidth - 8)) + 'px';
    style.top = (up ? area.top - this.list.offsetHeight - 6 : area.bottom + 6) + 'px';
    this.mark(this.select.selectedIndex);
  }

  close() {
    if (!this.open) return;
    this.list.hidePopover();
    this.button.setAttribute('aria-expanded', 'false');
    this.button.removeAttribute('aria-activedescendant');
  }

  mark(index, scroll = true) {
    this.at = index;
    [...this.list.children].forEach((item, i) => item.classList.toggle('at', i === index));
    const item = this.list.children[index];
    if (!item) return;
    this.button.setAttribute('aria-activedescendant', item.id);
    if (scroll) item.scrollIntoView({ block: 'nearest' });
  }

  move(from, step) {
    const options = this.select.options;
    for (let i = from; i >= 0 && i < options.length; i += step) if (!options[i].disabled) return this.mark(i);
  }

  choose(index) {
    const option = this.select.options[index];
    if (!option || option.disabled) return;
    const changed = index !== this.select.selectedIndex;
    this.select.selectedIndex = index;
    this.label();
    this.close();
    if (changed) this.select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  key(event) {
    const { key } = event, last = this.select.options.length - 1;
    if (event.metaKey || event.ctrlKey) return;
    if (!this.open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) { event.preventDefault(); this.show(); }
      return;
    }
    if (key === 'Tab') return this.choose(this.at);
    const steps = { ArrowDown: [this.at + 1, 1], ArrowUp: [this.at - 1, -1], Home: [0, 1], End: [last, -1] };
    if (steps[key]) this.move(...steps[key]);
    else if (key === 'Enter' || (key === ' ' && !this.typed)) this.choose(this.at);
    else if (key === 'Escape') { this.close(); event.stopPropagation(); }
    else if (key.length === 1) this.find(key);
    else return;
    event.preventDefault();
  }

  find(letter) { // typing jumps to the option that starts that way
    clearTimeout(this.forget);
    this.typed += letter.toLowerCase();
    this.forget = setTimeout(() => { this.typed = ''; }, 600);
    const index = [...this.select.options].findIndex((option) => !option.disabled && option.textContent.trim().toLowerCase().startsWith(this.typed));
    if (index >= 0) this.mark(index);
  }
}
if (matchMedia('(pointer: fine)').matches && 'popover' in HTMLElement.prototype) {
  for (const select of document.querySelectorAll('select')) new Dropdown(select);
}

// Light or dark. Follows the computer until someone chooses here.
const themeSwitch = document.querySelector('[data-theme-switch]'), systemDark = matchMedia('(prefers-color-scheme: dark)');
function showTheme(name) {
  document.documentElement.dataset.theme = name;
  themeSwitch.setAttribute('aria-checked', String(name === 'dark'));
}
showTheme(document.documentElement.dataset.theme);
themeSwitch.addEventListener('click', () => {
  const name = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('theme', name);
  showTheme(name);
});
systemDark.addEventListener('change', () => { if (!localStorage.getItem('theme')) showTheme(systemDark.matches ? 'dark' : 'light'); });
