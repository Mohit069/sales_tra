/** Immutable update of a nested value by dot-path, e.g. setIn(form, 'dimensions.pieces.0.name', 'Island'). */
export function setIn<T>(obj: T, path: string, value: unknown): T {
  const keys = path.split('.');
  const rec = (node: unknown, i: number): unknown => {
    if (i === keys.length) return value;
    const key = keys[i];
    if (Array.isArray(node)) {
      const idx = Number(key);
      const copy = node.slice();
      copy[idx] = rec(node[idx], i + 1);
      return copy;
    }
    const n = (node ?? {}) as Record<string, unknown>;
    return { ...n, [key]: rec(n[key], i + 1) };
  };
  return rec(obj, 0) as T;
}

export function getIn(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => (node == null ? undefined : (node as Record<string, unknown>)[key]), obj);
}
