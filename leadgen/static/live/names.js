// The names you give the agents: shown on the cards, the desks and in the step list.
export class Names {
  constructor(page, onChange) {
    this.cards = new Map([...page.querySelectorAll('[data-agent]')].map((card) => [card.dataset.agent, card]));
    this.onChange = onChange;
    for (const [agent, card] of this.cards) {
      const form = card.querySelector('[data-rename-form]');
      card.querySelector('[data-rename]').addEventListener('click', () => this.edit(agent));
      form.addEventListener('submit', (event) => { event.preventDefault(); this.save(agent, form); });
      card.querySelector('[data-cancel]').addEventListener('click', () => this.finish(agent));
      form.addEventListener('keydown', (event) => { if (event.key === 'Escape') this.finish(agent); });
      this.showRole(agent);
    }
  }

  of(agent) { return this.cards.get(agent).querySelector('[data-name]').textContent; }
  role(agent) { return this.cards.get(agent).dataset.role; }

  edit(agent) {
    const card = this.cards.get(agent), form = card.querySelector('[data-rename-form]');
    form.hidden = false;
    card.querySelector('.who').hidden = true;
    form.elements.name.value = this.of(agent) === this.role(agent) ? '' : this.of(agent);
    this.problem(form, '');
    form.elements.name.focus();
    form.elements.name.select();
  }

  finish(agent) {
    const card = this.cards.get(agent);
    card.querySelector('[data-rename-form]').hidden = true;
    card.querySelector('.who').hidden = false;
    card.querySelector('[data-rename]').focus();
  }

  async save(agent, form) {
    const button = form.querySelector('[data-save]');
    button.disabled = true;
    try {
      const reply = await fetch('/api/agents/' + agent + '/name', { method: 'POST', body: new URLSearchParams(new FormData(form)) });
      if (!reply.ok) throw new Error('HTTP ' + reply.status);
      this.cards.get(agent).querySelector('[data-name]').textContent = (await reply.json()).name;
      this.showRole(agent);
      this.finish(agent);
      this.onChange(agent);
    } catch {
      this.problem(form, 'The name was not saved. Try again.');
      form.elements.name.focus();
    } finally {
      button.disabled = false;
    }
  }

  problem(form, text) {
    const line = form.querySelector('[data-problem]');
    line.textContent = text;
    line.hidden = !text;
    if (text) form.elements.name.setAttribute('aria-invalid', 'true');
    else form.elements.name.removeAttribute('aria-invalid');
  }

  showRole(agent) { this.cards.get(agent).querySelector('[data-role-line]').hidden = this.of(agent) === this.role(agent); }
}
