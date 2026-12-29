// What the agents are doing, rebuilt from the recorded steps. No drawing and no network here.
export const AGENTS = ["discovery", "research", "qualification", "drafting"];

export const TRAYS = [
  ["qualified", "Draft ready", "#2E9B77"],
  ["review", "Needs review", "#DC6A41"],
  ["low_score", "Low score", "#C9A24A"],
  ["not_fit", "Not a fit", "#A3A3A3"],
];

export class RunState {
  constructor() {
    this.reset();
  }

  reset() {
    this.leads = new Map(); // id -> { id, name, place, active }
    this.busy = new Map(AGENTS.map((agent) => [agent, new Map()])); // agent -> lead id -> what it is doing
    this.done = new Map(AGENTS.map((agent) => [agent, 0]));
  }

  apply(step) {
    const busy = this.busy.get(step.agent);
    if (!busy) return;
    const key = step.lead_id || "all";
    if (step.state === "started")
      busy.set(key, { lead: step.lead, detail: step.detail });
    if (step.state === "finished" || step.state === "failed") {
      busy.delete(key);
      if (step.lead_id)
        this.done.set(step.agent, this.done.get(step.agent) + 1);
    }
    if (step.state === "found")
      this.done.set(step.agent, this.done.get(step.agent) + 1);
    if (step.lead_id) this.move(step);
  }

  move(step) {
    const lead = this.leads.get(step.lead_id) || {
      id: step.lead_id,
      name: step.lead,
    };
    this.leads.set(step.lead_id, lead);
    lead.active = step.state === "started";
    if (step.state === "started") lead.place = step.agent;
    else if (step.state === "found") lead.place = "research";
    else if (step.state === "failed") lead.place = "review";
    else if (step.agent === "research") lead.place = "qualification";
    else if (step.agent === "qualification")
      lead.place = step.outcome === "qualified" ? "drafting" : step.outcome;
    else lead.place = step.outcome;
  }

  // The run ended or was interrupted, so nobody is working on anything.
  settle() {
    for (const busy of this.busy.values()) busy.clear();
    for (const lead of this.leads.values()) lead.active = false;
  }
}
