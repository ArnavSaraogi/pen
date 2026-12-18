import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildLog, logFile, stateDir } from '../../src/paths.js';
import { cloneDir, createPen, newRecord, penDir, writeRecord } from '../../src/record.js';
import { useRealSecrets } from './helpers.js';
import { PEN } from './terminal.js';

const DAY = 24 * 60 * 60 * 1000;

function pen(...args: string[]) {
  return spawnSync('node', [PEN, ...args], { encoding: 'utf8' });
}

/** A pen record made by hand, last used `days` ago, with or without a clone. */
function makePen(name: string, days: number, withClone: boolean): void {
  const record = { ...newRecord(name, 'ArnavSaraogi/pen-playground', 'main'), lastUsed: new Date(Date.now() - days * DAY).toISOString() };
  createPen(record);
  writeRecord(record);
  mkdirSync(join(penDir(name), 'claude', 'projects'), { recursive: true });
  mkdirSync(join(buildLog(name), '..'), { recursive: true });
  writeFileSync(buildLog(name), 'build output\n');
  if (withClone) mkdirSync(join(cloneDir(record), '.git'), { recursive: true });
}

/** Makes the once-a-day automatic purge due again. */
function makePurgeDue(): void {
  const marker = join(stateDir(), 'pruned');
  if (existsSync(marker)) utimesSync(marker, new Date(Date.now() - 2 * DAY), new Date(Date.now() - 2 * DAY));
}

beforeEach(() => {
  useRealSecrets();
  rmSync(join(stateDir(), 'pruned'), { force: true });
});

describe('pen prune', () => {
  it('purges removed pens unused for more than 30 days, and nothing else', () => {
    makePen('old-removed', 31, false);
    makePen('new-removed', 2, false);
    makePen('old-stopped', 90, true);
    // Seen as done today, so the command's automatic purge doesn't get there first.
    writeFileSync(join(stateDir(), 'pruned'), '');

    const result = pen('prune');
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('purged old-removed\n');
    expect(existsSync(penDir('old-removed'))).toBe(false);
    expect(existsSync(buildLog('old-removed'))).toBe(false);
    expect(existsSync(penDir('new-removed'))).toBe(true);
    expect(existsSync(penDir('old-stopped'))).toBe(true);
    expect(readFileSync(logFile(), 'utf8')).toMatch(/pen prune: purged pen old-removed \(removed, last used \d{4}-\d\d-\d\d\)/);

    expect(pen('prune').stdout).toBe('Nothing to purge: no removed pen has gone unused for 30 days.\n');
  });

  it('runs on its own at most once a day, with any command, saying what it purged', () => {
    makePen('auto-a', 45, false);
    let result = pen('ls', '--all');
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('pen: purged auto-a: removed and not used for 30 days.');
    expect(existsSync(penDir('auto-a'))).toBe(false);
    expect(readFileSync(logFile(), 'utf8')).toContain('pen ls --all: purged pen auto-a automatically');

    makePen('auto-b', 45, false);
    result = pen('ls', '--all');
    expect(result.stderr).not.toContain('purged');
    expect(existsSync(penDir('auto-b'))).toBe(true);

    makePurgeDue();
    pen('ls');
    expect(existsSync(penDir('auto-b'))).toBe(false);
  });

  it('leaves alone a pen the command names', () => {
    makePen('named-old', 60, false);
    const result = pen('rm', 'named-old');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('named-old is already removed.');
    expect(existsSync(penDir('named-old'))).toBe(true);
  });
});
