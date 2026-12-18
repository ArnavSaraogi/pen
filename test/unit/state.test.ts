import { describe, expect, it } from 'vitest';
import { row, table } from '../../src/commands/ls.js';
import { describeWork } from '../../src/git.js';
import { newRecord } from '../../src/record.js';
import { deriveState, timeAgo } from '../../src/state.js';

describe('pen states', () => {
  it.each([
    [{ clone: true, container: 'running', claude: true }, 'active'],
    [{ clone: true, container: 'running', claude: false }, 'idle'],
    [{ clone: true, container: 'stopped', claude: false }, 'stopped'],
    [{ clone: true, container: 'missing', claude: false }, 'stopped'],
    [{ clone: false, container: 'missing', claude: false }, 'removed'],
  ] as const)('%j is %s', (facts, state) => {
    expect(deriveState(facts)).toBe(state);
  });
});

describe('unsaved work, in words', () => {
  it.each([
    [{ changedFiles: 0, unpushed: [] }, 'all pushed'],
    [{ changedFiles: 1, unpushed: [] }, '1 file changed'],
    [{ changedFiles: 4, unpushed: [] }, '4 files changed'],
    [{ changedFiles: 0, unpushed: [{ branch: 'main', commits: 1 }] }, '1 commit not pushed'],
    [{ changedFiles: 2, unpushed: [{ branch: 'fix', commits: 3 }] }, '2 files changed, 3 commits not pushed'],
    [{ changedFiles: 0, unpushed: [{ branch: 'a', commits: 1 }, { branch: 'b', commits: 2 }] }, '2 branches not pushed'],
  ])('%j is "%s"', (work, words) => {
    expect(describeWork(work)).toBe(words);
  });
});

describe('last used', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  it.each([
    ['2026-12-17T11:59:30Z', 'now'],
    ['2026-12-17T11:55:00Z', '5 min ago'],
    ['2026-12-17T11:00:00Z', '1 hour ago'],
    ['2026-12-17T07:00:00Z', '5 hours ago'],
    ['2026-12-16T11:00:00Z', '1 day ago'],
    ['2026-11-17T12:00:00Z', '30 days ago'],
  ])('%s is "%s"', (then, words) => {
    expect(timeAgo(new Date(then), now)).toBe(words);
  });
});

describe('the pen ls table', () => {
  it('lines up the columns like the spec', () => {
    const now = new Date('2026-12-17T12:00:00Z');
    const fix = { ...newRecord('fix-login', 'ArnavSaraogi/myapp', 'main'), lastUsed: '2026-12-17T11:55:00Z' };
    const add = { ...newRecord('add-tests', 'ArnavSaraogi/myapp', 'main'), lastUsed: '2026-12-17T10:00:00Z' };
    const rows = [
      ['NAME', 'REPO', 'STATE', 'WORK', 'LAST USED'],
      row({ record: fix, state: 'idle', container: undefined, work: { changedFiles: 0, unpushed: [] }, workError: undefined }, now),
      row({ record: add, state: 'active', container: undefined, work: { changedFiles: 4, unpushed: [] }, workError: undefined }, now),
    ];
    expect(table(rows)).toEqual([
      'NAME        REPO                 STATE    WORK              LAST USED',
      'fix-login   ArnavSaraogi/myapp   idle     all pushed        5 min ago',
      'add-tests   ArnavSaraogi/myapp   active   4 files changed   now',
    ]);
  });

  it('shows a removed pen without work', () => {
    const record = newRecord('old', 'o/r', 'main');
    expect(row({ record, state: 'removed', container: undefined, work: undefined, workError: undefined })[3]).toBe('-');
  });
});
