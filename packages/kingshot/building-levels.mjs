const LEVEL = /^(TG ?)?(\d+)(?:-(\d))?$/;

// The completed milestones have ranks 30, 35, 40, …; each has four intermediate steps.
export function buildingLevelRank(level, { legacy = false } = {}) {
  if (level === null || level === undefined) return null;
  const match = LEVEL.exec(level);
  if (!match) return null;
  const [, truegold, base, step] = match;
  if (step && !legacy && (step < '1' || step > '4' || !truegold && base !== '30')) return null;
  return (truegold ? 30 + 5 * Number(base) : Number(base)) + (step ? Number(step) : 0);
}
