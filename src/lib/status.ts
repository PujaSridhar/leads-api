export const STATUSES = ["new", "contacted", "qualified", "closed_won", "closed_lost"] as const;
export type Status = (typeof STATUSES)[number];

/**
 * Leads move forward through the pipeline one step at a time, and can be marked lost
 * from any open stage. Two deliberate choices:
 *  - closed_won is final. A sale that's done shouldn't be quietly reopened by a stray PATCH.
 *  - closed_lost can go back to contacted, because "lost" leads often come back months later
 *    and the agent should be able to pick the same record back up, history and all.
 * Skipping stages (new -> qualified, new -> closed_won) isn't allowed, so the
 * pipeline numbers the team reports on stay meaningful.
 * Keep this in sync with check_lead_status_transition() in the migration.
 */
export const TRANSITIONS: Record<Status, readonly Status[]> = {
  new: ["contacted", "closed_lost"],
  contacted: ["qualified", "closed_lost"],
  qualified: ["closed_won", "closed_lost"],
  closed_won: [],
  closed_lost: ["contacted"],
};

export const isStatus = (value: unknown): value is Status =>
  typeof value === "string" && (STATUSES as readonly string[]).includes(value);

export function canTransition(from: Status, to: Status): boolean {
  return TRANSITIONS[from].includes(to);
}
