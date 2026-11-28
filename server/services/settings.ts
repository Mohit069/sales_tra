import { get, json, run } from '../db';
import { mergeSettings } from '../../shared/defaults';
import type { Settings } from '../../shared/types';

let cache: Settings | null = null;

export function getSettings(): Settings {
  if (!cache) {
    const row = get<{ value: string }>(`SELECT value FROM settings WHERE key = 'app'`);
    cache = mergeSettings(json(row?.value, {}));
  }
  return cache;
}

export function saveSettings(s: Settings): Settings {
  const merged = mergeSettings(s);
  run(
    `INSERT INTO settings (key, value, updated_at) VALUES ('app', :v, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    { v: JSON.stringify(merged) },
  );
  cache = merged;
  return merged;
}
