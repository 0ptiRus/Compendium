import { termKey } from "./extract.js";

export function planMerge(existing, incoming) {
  const added = [],
    duplicates = [],
    conflicts = [],
    blocked = [];
  const targets = new Map(),
    source = new Map();
  existing.forEach(([term], i) => {
    const key = termKey(term);
    targets.set(key, targets.has(key) ? -1 : i);
  });
  for (const row of incoming) {
    const key = termKey(row[0]);
    if (!source.has(key)) source.set(key, new Map());
    const variants = source.get(key);
    const values = JSON.stringify(row.slice(1, 3));
    const previous = variants.get(values);
    if (previous) {
      duplicates.push(row);
      if (previous[3] !== row[3] && row[1]) previous[3] = 2;
    } else variants.set(values, row.slice());
  }
  for (const [key, variants] of source) {
    const row = variants.values().next().value;
    const index = targets.get(key);
    if (variants.size > 1 || index === -1) {
      blocked.push({
        term: row[0],
        reason: variants.size > 1 ? "file" : "glossary",
      });
      continue;
    }
    if (index === undefined) {
      added.push(row);
      continue;
    }
    const before = existing[index];
    const translation = row[1] || before[1];
    const note = row[2] || before[2];
    if (translation === before[1] && note === before[2]) duplicates.push(row);
    else
      conflicts.push({
        index,
        before,
        after: [
          before[0],
          translation,
          note,
          translation === before[1] ? before[3] : 2,
        ],
      });
  }
  return { added, duplicates, conflicts, blocked };
}

export function applyMerge(existing, plan, selected) {
  const next = existing.slice();
  for (const conflict of plan.conflicts) {
    if (selected.has(conflict.index)) next[conflict.index] = conflict.after;
  }
  return next.concat(plan.added);
}
