import { useMemo, useState } from 'react';

// The cards of one tab, and which of them are ticked for its compare plot. `create(index, fields)` makes
// a new card. The functions never change, so cards that weren't edited aren't redrawn.
export function useCards(create) {
  const [cards, setCards] = useState([]);
  const [compareIds, setCompareIds] = useState([]);
  const actions = useMemo(() => ({
    add: () => setCards((prev) => [...prev, create(prev.length)]),
    // Adds a card with the settings of another one, apart from the new `fields`.
    copy: (id, fields) => setCards((prev) => {
      const { id: oldId, color, ...settings } = prev.find((c) => c.id === id);
      return [...prev, create(prev.length, { ...settings, ...fields })];
    }),
    update: (id, patch) => setCards((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c))),
    remove: (id) => {
      setCards((prev) => prev.filter((c) => c.id !== id));
      setCompareIds((prev) => prev.filter((x) => x !== id));
    },
    toggleCompare: (id) => setCompareIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])),
    load: (next) => { setCards(next); setCompareIds([]); },
  }), [create]);
  return { cards, compareIds, ...actions };
}

// For memo(): lists count as unchanged when they hold the same items.
const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);
export const sameProps = (before, after) => Object.keys(after).every((key) => before[key] === after[key] || sameList(before[key], after[key]));
