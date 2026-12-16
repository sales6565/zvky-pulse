// Ported verbatim from prototype PulseCore (app.js, "defaults").
import type { Settings, State } from './types.js';

export const DEFAULT_LEVELS = ['Intern', 'Trainee', 'Junior', 'Mid-Level', 'Senior', 'Lead', 'Principal', 'Specialist', 'Freelancer', 'Contractor'];
export const DEFAULT_SOFTWARE = ['Photoshop', 'Illustrator', 'After Effects', 'Spine', 'Adobe Animate', 'Blender', 'Maya', '3ds Max', 'Unity', 'Unreal Engine', 'Figma', 'Premiere Pro', 'Houdini', 'Cocos Creator', 'Anima2D', 'Substance Painter', 'ZBrush'];
// Only skills that literally name a tool map to software. Painting/concept skills are left for producers to fill.
export const SKILL_TO_SOFTWARE: Record<string, string> = {
  'animation- spine': 'Spine', 'animation- ae': 'After Effects', 'animation- flash': 'Adobe Animate', 'animation- unity': 'Unity',
  'technical art - unity': 'Unity', 'animation- cocos': 'Cocos Creator', 'animation- maya': 'Maya', 'animation- anima 2d': 'Anima2D',
};
export const PALETTE = ['#3E5BD8', '#16968A', '#7A4CC8', '#2E8BD6', '#3C9A4A', '#B83A93', '#869628', '#1E9DB3', '#2D4EA0', '#9C76D4', '#2F7A57',
  '#5363E6', '#9E3A6E', '#4A77A8', '#4FAE82', '#6B3E9E', '#3D6BD9', '#15876B', '#B04BB3', '#6C8A3A', '#3A5889', '#0F7FA0', '#8455B8', '#50822E'];

/**
 * Default settings. The prototype hard-codes the three managers' names in `managers`; production replaces that
 * setting with roles (handoff doc 07), so the port leaves it empty instead of carrying real names into the repo.
 * The engine never reads `managers`.
 */
export function defaultSettings(): Settings {
  return {
    levels: DEFAULT_LEVELS.slice(), software: DEFAULT_SOFTWARE.slice(), departments: ['2D', '3D'], disciplines: [],
    workDays: [1, 2, 3, 4, 5], holidays: [], managers: [], longIdleDays: 10, endingSoonDays: 7,
    statuses: ['Active', 'Starting soon', 'On hold', 'Completed', 'Closed'], priorities: ['High', 'Normal', 'Low'],
    leaveTypes: ['Planned Leave', 'Sick / Casual Leave', 'Half Day', 'Unpaid', 'Other'],
  };
}

export function emptyState(): State {
  return { settings: defaultSettings(), resources: [], clients: [], projects: [], alloc: {}, snapshots: [] };
}
