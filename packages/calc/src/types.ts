/**
 * The studio state as GET /api/state returns it (apps/server/src/services/state.ts). Shared by the web app and the
 * server-side executive report so both compute from the same shape.
 */
import type { Range, State } from '@pulse/core';

export interface ResourceView {
  id: string;
  name: string;
  aliases: string[];
  empId: string;
  empIdTemp: boolean;
  dept: string;
  primary: string;
  secondary: string[];
  software: string[];
  proficiency: Record<string, string>;
  level: string;
  designation: string;
  joining: string;
  exit?: string;
  status: 'Active' | 'Upcoming' | 'Inactive';
  src: string;
  edited: Record<string, boolean>;
  version: number;
  allocVersion: number;
  teams: string[];
}
export interface ClientView {
  id: string;
  name: string;
  code: string;
  color: string;
  notes: string;
  archived: boolean;
  version: number;
}
export interface OwnerView {
  role: 'co_producer' | 'lead';
  name: string;
  discipline: string;
  userId: number | null;
}
export interface ProjectView {
  id: string;
  name: string;
  clientId: string;
  producer: string;
  producerUserId: number | null;
  coProducers: string[];
  leads: { name: string; discipline: string }[];
  owners: OwnerView[];
  start?: string;
  end?: string;
  status: string;
  priority: 'High' | 'Normal' | 'Low';
  headcount: number | null;
  notes: string;
  archived: boolean;
  version: number;
}
export interface StudioState {
  today: string;
  /** Bookings that ended before this date are not loaded (P-26 history window). */
  historyFrom?: string;
  dataVersion: string;
  settings: State['settings'] & { proficiencyLevels?: string[]; disciplines: string[] };
  settingsVersions: Record<string, number>;
  resources: ResourceView[];
  clients: ClientView[];
  projects: ProjectView[];
  alloc: Record<string, Range[]>;
  teams: { id: number; name: string; kind: string }[];
  users: { id: number; name: string; role: string }[];
}
