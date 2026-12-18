import { mkdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { logEvent } from '../log.js';
import { stateDir } from '../paths.js';
import { listRecords, type PenRecord } from '../record.js';
import { hasClone } from '../state.js';
import type { Command } from './index.js';
import { removePen } from './rm.js';

/** Removed pens are purged once unused for this long: Claude's own default for keeping chats. */
export const KEEP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface Candidate {
  record: PenRecord;
  removed: boolean;
}

/**
 * The pens to purge: removed ones not used for more than 30 days. Pens with a
 * clone (even stopped ones, which may hold unpushed work) are never purged.
 */
export function choosePurge(pens: Candidate[], now: Date = new Date()): PenRecord[] {
  return pens
    .filter(({ record, removed }) => removed && now.getTime() - Date.parse(record.lastUsed) > KEEP_DAYS * DAY_MS)
    .map(({ record }) => record);
}

/** Purges what `choosePurge` picks, except pens named in `keep`, and returns their names. */
export async function prune(options: { keep?: string[]; now?: Date; reason?: string } = {}): Promise<string[]> {
  const keep = new Set(options.keep ?? []);
  const pens = listRecords()
    .filter((record) => !keep.has(record.name))
    .map((record) => ({ record, removed: !hasClone(record) }));
  const purged: string[] = [];
  for (const record of choosePurge(pens, options.now)) {
    await removePen(record, true);
    logEvent(`purged pen ${record.name}${options.reason ?? ''} (removed, last used ${record.lastUsed.slice(0, 10)})`);
    purged.push(record.name);
  }
  return purged;
}

function prunedFile(): string {
  return join(stateDir(), 'pruned');
}

export function autoPruneIsDue(now: Date = new Date()): boolean {
  try {
    return now.getTime() - statSync(prunedFile()).mtimeMs >= DAY_MS;
  } catch {
    return true;
  }
}

function markPruned(now: Date): void {
  mkdirSync(stateDir(), { recursive: true });
  writeFileSync(prunedFile(), '');
  utimesSync(prunedFile(), now, now);
}

/**
 * The automatic purge any pen command does, at most once a day. It leaves
 * alone pens the command names (`pen resume old-pen` shouldn't purge it
 * first), and a failure only warns: the command goes on.
 */
export async function autoPrune(keep: string[], now: Date = new Date()): Promise<void> {
  if (!autoPruneIsDue(now)) return;
  markPruned(now);
  try {
    const purged = await prune({ keep, now, reason: ' automatically' });
    if (purged.length > 0) {
      process.stderr.write(`pen: purged ${purged.join(', ')}: removed and not used for ${KEEP_DAYS} days.\n`);
    }
  } catch (error) {
    process.stderr.write(`pen: couldn't purge old removed pens (pen tries again tomorrow): ${(error as Error).message}\n`);
  }
}

export const pruneCommand: Command = {
  name: 'prune',
  usage: 'prune',
  summary: `Purge removed pens not used for ${KEEP_DAYS} days`,
  details: [
    `Removed pens not used for more than ${KEEP_DAYS} days lose their chats and build log, as \`pen rm --purge\` would.`,
    'Any pen command does this at most once a day. Stopped pens are never purged.',
  ],
  positionals: { min: 0, max: 0 },
  async run() {
    const purged = await prune();
    process.stdout.write(
      purged.length > 0 ? `purged ${purged.join(', ')}\n` : `Nothing to purge: no removed pen has gone unused for ${KEEP_DAYS} days.\n`,
    );
  },
};
