import fs from 'node:fs';
import path from 'node:path';
import { STATE_FILE } from './env';

export interface E2eState {
  admin?: { email: string; password: string; userId: string };
  chair?: { email: string; password: string; userId: string };
  conferences?: Record<string, { id: string; acronym: string; year: number; name: string }>;
  users?: Record<string, { email: string; password: string; userId?: string; name: string; affiliation: string; country: string }>;
  papers?: Record<string, { id: string; conferenceKey: string; title: string; authorKey: string }>;
  [key: string]: unknown;
}

export const readState = (): E2eState => {
  if (!fs.existsSync(STATE_FILE)) return {};
  return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as E2eState;
};

export const writeState = (patch: Partial<E2eState>): E2eState => {
  const current = readState();
  const next: E2eState = { ...current, ...patch };
  if (patch.users) next.users = { ...current.users, ...patch.users };
  if (patch.papers) next.papers = { ...current.papers, ...patch.papers };
  if (patch.conferences) next.conferences = { ...current.conferences, ...patch.conferences };
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2));
  return next;
};

export const requireState = <T>(value: T | undefined, label: string): T => {
  if (value === undefined || value === null) {
    throw new Error(`Shared E2E state is missing "${label}". Did the setup project run first?`);
  }
  return value;
};
