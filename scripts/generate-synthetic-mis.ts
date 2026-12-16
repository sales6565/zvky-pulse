/**
 * Writes synthetic MIS workbooks (no real data) for manual testing of imports:
 *   npm run fixtures:synthetic -- [outDir]
 * Default output: tests/fixtures/synthetic/
 */
import fs from 'node:fs';
import path from 'node:path';
import { generateSyntheticMis } from '../tests/support/synthetic-mis.js';

const out = path.resolve(process.argv[2] || 'tests/fixtures/synthetic');
fs.mkdirSync(out, { recursive: true });
const { planner, running, expected } = await generateSyntheticMis();
fs.writeFileSync(path.join(out, 'Synthetic_Studio Planner_FY2026 - 2027 - 03_01.xlsx'), planner);
fs.writeFileSync(path.join(out, 'Synthetic_ Running project List_03_01.xlsx'), running);
fs.writeFileSync(path.join(out, 'expected.json'), JSON.stringify(expected, null, 2) + '\n');
console.log(`Synthetic MIS pair written to ${out}`);
