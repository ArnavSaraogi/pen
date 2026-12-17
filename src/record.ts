import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as claude from './agents/claude.js';
import { PenError, UsageError } from './errors.js';
import { pensDir } from './paths.js';

/** The pen.json format. Bumped when it changes in a way older pens can't read. */
export const RECORD_VERSION = 1;

/** pens/<name>/pen.json: what pen knows about a pen that it can't work out from the things themselves. */
export interface PenRecord {
  version: number;
  name: string;
  /** owner/repo on GitHub. */
  repo: string;
  /** The branch the pen started from. */
  startBranch: string;
  /** The pen's own image, once built. */
  image?: string;
  /** When the pen was created (ISO 8601). */
  created: string;
  /** When Claude or a shell was last started or left in it (ISO 8601). */
  lastUsed: string;
  /** The branch the clone was on when `pen rm` removed it. */
  removedBranch?: string;
}

// ---------------------------------------------------------------------------
// Names

export const NAME_MAX = 40;
const NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

/** Why a name can't be used, or undefined if it's fine. */
export function nameProblem(name: string): string | undefined {
  if (!NAME_PATTERN.test(name)) {
    return `"${name}" isn't a valid pen name: use lowercase letters, digits and dashes, starting with a letter.`;
  }
  if (name.length > NAME_MAX) return `"${name}" is too long for a pen name: use at most ${NAME_MAX} characters.`;
  return undefined;
}

export function checkName(name: string): void {
  const problem = nameProblem(name);
  if (problem) throw new UsageError(problem, 'For example: fix-login, add-tests-2.');
}

// ---------------------------------------------------------------------------
// Folders

/** pens/<name>/ */
export function penDir(name: string): string {
  return join(pensDir(), name);
}

export function recordFile(name: string): string {
  return join(penDir(name), 'pen.json');
}

/** pens/<name>/claude/: Claude's folder, mounted at ~/.claude. pen never edits anything inside. */
export function agentDir(name: string): string {
  return join(penDir(name), claude.STATE_FOLDER);
}

/** pens/<name>/clone/: holds only the clone, so a Compose mount of `../..` sees nothing else. */
export function cloneParent(name: string): string {
  return join(penDir(name), 'clone');
}

/** The repo's name, from owner/repo. */
export function repoName(repo: string): string {
  return repo.slice(repo.indexOf('/') + 1);
}

/** pens/<name>/clone/<repo>/: the clone. */
export function cloneDir(record: Pick<PenRecord, 'name' | 'repo'>): string {
  return join(cloneParent(record.name), repoName(record.repo));
}

// ---------------------------------------------------------------------------
// Reading and writing

function parseRecord(name: string, text: string): PenRecord {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new PenError(
      `${recordFile(name)} isn't valid JSON: ${(error as Error).message}`,
      `Fix it by hand, or delete the pen with \`pen rm ${name} --purge\`.`,
    );
  }
  const record = raw as Partial<PenRecord>;
  if (typeof record !== 'object' || record === null || typeof record.version !== 'number') {
    throw new PenError(`${recordFile(name)} isn't a pen record.`, `Delete the pen with \`pen rm ${name} --purge\`.`);
  }
  if (record.version > RECORD_VERSION) {
    throw new PenError(
      `pen ${name} was made by a newer version of pen (record format ${record.version}).`,
      'Update pen: `git pull && npm install && npm run build` in its folder.',
    );
  }
  for (const field of ['name', 'repo', 'startBranch', 'created', 'lastUsed'] as const) {
    if (typeof record[field] !== 'string') {
      throw new PenError(
        `${recordFile(name)} is missing "${field}".`,
        `Fix it by hand, or delete the pen with \`pen rm ${name} --purge\`.`,
      );
    }
  }
  return record as PenRecord;
}

/** The pen's record, or undefined if there's no pen by that name. */
export function readRecord(name: string): PenRecord | undefined {
  let text: string;
  try {
    text = readFileSync(recordFile(name), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  return parseRecord(name, text);
}

/** The pen's record, or an error pointing to `pen ls --all` and `pen new`. */
export function requireRecord(name: string): PenRecord {
  checkName(name);
  const record = readRecord(name);
  if (!record) {
    throw new PenError(
      `there's no pen called ${name} on this machine.`,
      'Run `pen ls --all` to see the pens here, or `pen new <repo> <name>` to make one. ' +
        'Branches it pushed are still on GitHub: `pen new <repo> <name> --from <branch>` brings the code back.',
    );
  }
  return record;
}

export function writeRecord(record: PenRecord): void {
  const file = recordFile(record.name);
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(record, null, 2) + '\n');
  renameSync(temporary, file);
}

/** Records that the pen was just used (Claude or a shell started or left). */
export function touch(record: PenRecord, now: Date = new Date()): PenRecord {
  const updated = { ...record, lastUsed: now.toISOString() };
  try {
    writeRecord(updated);
  } catch (error) {
    // The pen may have been purged from another terminal meanwhile.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return updated;
}

/** Every pen with a record, sorted by name. Pens with unreadable records are skipped with a warning. */
export function listRecords(): PenRecord[] {
  let names: string[];
  try {
    names = readdirSync(pensDir()).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const records: PenRecord[] = [];
  for (const name of names) {
    if (nameProblem(name)) continue;
    try {
      const record = readRecord(name);
      if (record) records.push(record);
    } catch (error) {
      if (!(error instanceof PenError)) throw error;
      process.stderr.write(`pen: skipping ${name}: ${error.message}\n`);
    }
  }
  return records;
}

/** Whether the name is used on this machine, by any pen, removed ones included. */
export function nameTaken(name: string): boolean {
  try {
    readdirSync(penDir(name));
    return true;
  } catch {
    return false;
  }
}

/**
 * Creates the pen's folders and its first record. Fails if the name is
 * already used, even when two `pen new` race for it.
 */
export function createPen(record: PenRecord): void {
  mkdirSync(pensDir(), { recursive: true });
  try {
    mkdirSync(penDir(record.name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new PenError(
        `the name ${record.name} is already used on this machine.`,
        `Pick another name, or run \`pen ls --all\` to see the pens here (\`pen rm ${record.name} --purge\` frees a name).`,
      );
    }
    throw error;
  }
  mkdirSync(agentDir(record.name));
  mkdirSync(cloneParent(record.name));
  writeRecord(record);
}

/** A new record, as `pen new` makes it. */
export function newRecord(name: string, repo: string, startBranch: string, now: Date = new Date()): PenRecord {
  return {
    version: RECORD_VERSION,
    name,
    repo,
    startBranch,
    created: now.toISOString(),
    lastUsed: now.toISOString(),
  };
}

/** Deletes everything on the machine for the pen: record, Claude's folder and clone. */
export function deletePenFolder(name: string): void {
  rmSync(penDir(name), { recursive: true, force: true });
}
