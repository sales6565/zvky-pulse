/** Legacy engine ≡ TypeScript engine on several synthetic MIS pairs (needs the private handoff for the legacy engine). */
import { describe, expect, it } from 'vitest';
import * as T from '@pulse/core';
import { readWorkbook, XLSX } from '@pulse/xlsx';
import { handoffAvailable, loadLegacyEngine } from '../support/handoff.js';
import { generateSyntheticMis } from '../support/synthetic-mis.js';
import { plainMatrix, stripIds } from '../support/compare.js';

describe.skipIf(!handoffAvailable())('legacy ≡ TypeScript on synthetic MIS pairs', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    it(`seed ${seed}`, async () => {
      const L = loadLegacyEngine();
      const g = await generateSyntheticMis({ seed, people: 30 + seed * 4 });
      const pw = await readWorkbook(g.planner),
        rw = await readWorkbook(g.running);
      const run = (eng: any) => {
        const P = eng.parsePlanner(XLSX, pw),
          R = eng.parseRunning(XLSX, rw);
        const settings = eng.defaultSettings();
        delete settings.managers;
        P.holidays.forEach((h: any) => settings.holidays.push(h));
        const inc = eng.incomingFrom(P, R, settings);
        inc.holidays = P.holidays;
        const { state, preview } = eng.mergeImport(eng.emptyState(), inc, {
          by: 't',
          at: 't',
          decisions: {},
        });
        delete state.settings.managers;
        const end = eng.addDays(inc.start, inc.days - 1);
        const M = eng.buildMatrix(state, { start: inc.start, end, planEnd: end });
        return {
          P,
          R,
          inc,
          state: stripIds(state),
          preview,
          M: plainMatrix(M),
          w: eng.warnings(state, M, g.expected.asOf),
        };
      };
      expect(run(T)).toEqual(run(L));
    });
  }
});
