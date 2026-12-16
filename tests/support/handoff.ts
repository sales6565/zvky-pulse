/**
 * Access to the private handoff workspace (git-ignored). Tests that need it call `handoffAvailable()` and skip
 * when it is absent, so CI never needs (or sees) confidential data.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const HANDOFF_DIR = path.resolve(
  repoRoot,
  process.env.PULSE_HANDOFF_DIR || 'handoff/PULSE-developer-handoff',
);

export const handoffAvailable = (): boolean => fs.existsSync(path.join(HANDOFF_DIR, 'prototype/src/app.js'));

/** Load the ORIGINAL prototype engine (PulseCore section of app.js) exactly as the handoff reference test does. */

export function loadLegacyEngine(): any {
  const app = fs.readFileSync(path.join(HANDOFF_DIR, 'prototype/src/app.js'), 'utf8');
  const marker = '/* ZVKY Pulse — app base */';
  const idx = app.indexOf(marker);
  if (idx < 0) throw new Error('Engine marker not found in app.js');
  const m = { exports: {} };
  new Function('module', 'self', app.slice(0, idx))(m, undefined);
  return m.exports;
}

export function samplePair(dateDir: '2026-11-03' | '2026-12-08'): { planner: string; running: string } {
  const dir = path.join(HANDOFF_DIR, 'sample-data', dateDir);
  const files = fs.readdirSync(dir);
  const planner = files.find((f) => /studio planner/i.test(f));
  const running = files.find((f) => /running project/i.test(f));
  if (!planner || !running) throw new Error(`MIS pair not found in ${dir}`);
  return { planner: path.join(dir, planner), running: path.join(dir, running) };
}

export const readJson = <T>(rel: string): T =>
  JSON.parse(fs.readFileSync(path.join(HANDOFF_DIR, rel), 'utf8')) as T;
