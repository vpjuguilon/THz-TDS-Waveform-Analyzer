// Remembers the last result worked out for an object (a card, or a dataset's amplitude array), so that
// editing one card doesn't recompute the others and switching tabs doesn't recompute anything.
// An entry goes away together with its object.
export function createCache() {
  const entries = new WeakMap();
  return (owner, inputs, compute) => {
    const last = entries.get(owner);
    if (last && last.inputs.length === inputs.length && last.inputs.every((v, i) => Object.is(v, inputs[i]))) return last.result;
    const result = compute();
    entries.set(owner, { inputs, result });
    return result;
  };
}
