import { useSyncExternalStore } from 'react';

/** Tiny persistent store (localStorage) usable from any component. */
export function createStore<T>(key: string, initial: T) {
  let state: T = initial;
  try {
    const raw = localStorage.getItem(key);
    if (raw) state = JSON.parse(raw);
  } catch { /* ignore */ }
  const listeners = new Set<() => void>();
  const set = (next: T | ((s: T) => T)) => {
    state = typeof next === 'function' ? (next as (s: T) => T)(state) : next;
    try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* ignore */ }
    listeners.forEach((l) => l());
  };
  const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
  const useStore = () => useSyncExternalStore(subscribe, () => state, () => state);
  return { get: () => state, set, subscribe, useStore };
}

/** Surfaces picked in the catalogue, waiting to be added to a quotation. */
export interface Picked { productId: number; addedAt: number }
export const selection = createStore<Picked[]>('artizia.selection', []);

export const toggleSelected = (productId: number) =>
  selection.set((s) => (s.some((x) => x.productId === productId) ? s.filter((x) => x.productId !== productId) : [...s, { productId, addedAt: Date.now() }]));
export const clearSelection = () => selection.set([]);

export const uiPrefs = createStore<{ catalogueView: 'grid' | 'list'; sidebarCollapsed: boolean }>('artizia.ui', { catalogueView: 'grid', sidebarCollapsed: false });
