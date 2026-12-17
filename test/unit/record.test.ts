import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PenError, UsageError } from '../../src/errors.js';
import { pensDir } from '../../src/paths.js';
import {
  NAME_MAX,
  RECORD_VERSION,
  agentDir,
  checkName,
  cloneDir,
  cloneParent,
  createPen,
  listRecords,
  nameProblem,
  nameTaken,
  newRecord,
  readRecord,
  recordFile,
  requireRecord,
  writeRecord,
} from '../../src/record.js';

let stderr = '';
beforeEach(() => {
  rmSync(pensDir(), { recursive: true, force: true });
  stderr = '';
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
});
afterEach(() => vi.restoreAllMocks());

describe('pen names', () => {
  it.each(['fix-login', 'a', 'add-tests-2', 'x1', 'a'.repeat(NAME_MAX)])('accepts %s', (name) => {
    expect(nameProblem(name)).toBeUndefined();
  });

  it.each(['Fix-login', '1fix', '-fix', 'fix_login', 'fix login', 'fix.login', '', 'ü', 'a'.repeat(NAME_MAX + 1)])(
    'refuses %j',
    (name) => {
      expect(nameProblem(name)).toBeDefined();
      expect(() => checkName(name)).toThrow(UsageError);
    },
  );

  it('explains the rule', () => {
    expect(nameProblem('Fix')).toContain('lowercase letters, digits and dashes, starting with a letter');
  });
});

describe('pen records', () => {
  const now = new Date('2026-12-17T10:00:00Z');

  it('creates the folders and pen.json, with a format version', () => {
    createPen(newRecord('fix-login', 'ArnavSaraogi/myapp', 'main', now));
    expect(existsSync(agentDir('fix-login'))).toBe(true);
    expect(existsSync(cloneParent('fix-login'))).toBe(true);
    expect(readRecord('fix-login')).toEqual({
      version: RECORD_VERSION,
      name: 'fix-login',
      repo: 'ArnavSaraogi/myapp',
      startBranch: 'main',
      created: now.toISOString(),
      lastUsed: now.toISOString(),
    });
  });

  it('puts the clone in a folder of its own', () => {
    const record = newRecord('fix-login', 'ArnavSaraogi/myapp', 'main', now);
    expect(cloneDir(record)).toBe(join(pensDir(), 'fix-login', 'clone', 'myapp'));
    expect(agentDir('fix-login')).toBe(join(pensDir(), 'fix-login', 'claude'));
  });

  it('refuses a name already used, including by a removed pen', () => {
    createPen(newRecord('fix-login', 'ArnavSaraogi/myapp', 'main', now));
    expect(nameTaken('fix-login')).toBe(true);
    expect(nameTaken('other')).toBe(false);
    expect(() => createPen(newRecord('fix-login', 'ArnavSaraogi/other', 'main', now))).toThrow(
      'the name fix-login is already used on this machine.',
    );
  });

  it('updates a record', () => {
    const record = newRecord('fix-login', 'ArnavSaraogi/myapp', 'main', now);
    createPen(record);
    writeRecord({ ...record, removedBranch: 'fix/redirect' });
    expect(readRecord('fix-login')?.removedBranch).toBe('fix/redirect');
  });

  it('lists every pen by name, skipping unreadable ones with a warning', () => {
    createPen(newRecord('b-pen', 'o/r', 'main', now));
    createPen(newRecord('a-pen', 'o/r', 'main', now));
    mkdirSync(join(pensDir(), 'broken'));
    writeFileSync(recordFile('broken'), '{');
    mkdirSync(join(pensDir(), 'Not_A_Pen'));
    expect(listRecords().map((r) => r.name)).toEqual(['a-pen', 'b-pen']);
    expect(stderr).toContain('skipping broken');
  });

  it('has no pens before the first one', () => {
    expect(listRecords()).toEqual([]);
    expect(readRecord('nothing')).toBeUndefined();
  });

  it('points to pen ls --all and pen new when there is no such pen', () => {
    try {
      requireRecord('ghost');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(PenError);
      expect((error as PenError).message).toBe("there's no pen called ghost on this machine.");
      expect((error as PenError).hint).toContain('pen ls --all');
      expect((error as PenError).hint).toContain('pen new');
    }
  });

  it('refuses records from a newer pen', () => {
    createPen(newRecord('future', 'o/r', 'main', now));
    writeFileSync(recordFile('future'), JSON.stringify({ ...newRecord('future', 'o/r', 'main', now), version: 99 }));
    expect(() => readRecord('future')).toThrow('made by a newer version of pen');
  });
});
