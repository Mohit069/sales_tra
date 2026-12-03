/**
 * Loads the product catalogue and edge profiles from JSON files.
 * Files are re-read automatically when they change, so the team can update
 * products, thicknesses or edge profiles without restarting the server.
 */
import fs from 'node:fs';
import { assertCatalogue, assertEdgeProfiles } from '../../shared/catalogue';
import type { Catalogue, EdgeProfile } from '../../shared/types';

function cachedJson<T>(file: string, parse: (v: unknown) => T): () => T {
  let mtime = -1;
  let value: T;
  return () => {
    const stat = fs.statSync(file);
    if (stat.mtimeMs !== mtime) {
      const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
      try {
        value = parse(JSON.parse(raw));
      } catch (err) {
        throw new Error(`Could not load ${file}: ${(err as Error).message}`);
      }
      mtime = stat.mtimeMs;
    }
    return value;
  };
}

export interface ConfigFiles {
  catalogue(): Catalogue;
  edgeProfiles(): EdgeProfile[];
}

export function createConfigFiles(cataloguePath: string, edgeProfilesPath: string): ConfigFiles {
  const catalogue = cachedJson(cataloguePath, assertCatalogue);
  const edgeProfiles = cachedJson(edgeProfilesPath, assertEdgeProfiles);
  // Fail fast at startup if either file is invalid.
  catalogue();
  edgeProfiles();
  return { catalogue, edgeProfiles };
}
