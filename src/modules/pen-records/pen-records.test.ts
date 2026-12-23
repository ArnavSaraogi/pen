import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PenError, UsageError } from '../../platform/errors/index.js';
import { pensFolder } from '../../platform/paths/index.js';
import {
    PEN_NAME_MAX_LENGTH,
    PEN_RECORD_VERSION,
    checkPenName,
    checkPenNameIsFree,
    createPenRecord,
    findPenNameProblem,
    findPenRecord,
    listPenRecords,
    markPenUsed,
    penPaths,
    updatePenRecord,
} from './pen-records.js';

const now = new Date('2026-12-17T10:00:00Z');

beforeEach(() => {
    rmSync(pensFolder(), { recursive: true, force: true });
    vi.useFakeTimers({ now, toFake: ['Date'] });
});
afterEach(() => {
    vi.useRealTimers();
});

describe('pen names', () => {
    it.each(['fix-login', 'a', 'add-tests-2', 'x1', 'a'.repeat(PEN_NAME_MAX_LENGTH)])('accepts %s', (name) => {
        expect(findPenNameProblem(name)).toBeUndefined();
    });

    it.each([
        'Fix-login',
        '1fix',
        '-fix',
        'fix_login',
        'fix login',
        'fix.login',
        '',
        'ü',
        'a'.repeat(PEN_NAME_MAX_LENGTH + 1),
    ])('refuses %j', (name) => {
        expect(findPenNameProblem(name)).toBeDefined();
        expect(() => {
            checkPenName(name);
        }).toThrow(UsageError);
    });
});

describe('pen records', () => {
    const newPen = { name: 'fix-login', repo: 'ArnavSaraogi/myapp', startBranch: 'main' };

    it('creates the folders and pen.json, with a format version', () => {
        createPenRecord(newPen);
        expect(existsSync(penPaths('fix-login').claudeFolder)).toBe(true);
        expect(existsSync(penPaths('fix-login').cloneParentFolder)).toBe(true);
        expect(findPenRecord('fix-login')).toEqual({
            version: PEN_RECORD_VERSION,
            ...newPen,
            isSetUp: false,
            created: now.toISOString(),
            lastUsed: now.toISOString(),
        });
    });

    it('refuses a name already used, including by a removed pen', () => {
        createPenRecord(newPen);
        expect(() => {
            checkPenNameIsFree('other');
        }).not.toThrow();
        expect(() => createPenRecord({ ...newPen, repo: 'ArnavSaraogi/other' })).toThrow(PenError);
    });

    it('changes only the given fields, keeping what another command wrote', () => {
        createPenRecord(newPen);
        updatePenRecord({ name: 'fix-login', changes: { removedBranch: 'fix/redirect' } });
        vi.setSystemTime(new Date('2026-12-18T10:00:00Z'));
        markPenUsed('fix-login');
        expect(findPenRecord('fix-login')).toMatchObject({
            removedBranch: 'fix/redirect',
            lastUsed: '2026-12-18T10:00:00.000Z',
        });
        updatePenRecord({ name: 'fix-login', changes: { removedBranch: undefined } });
        expect(findPenRecord('fix-login')?.removedBranch).toBeUndefined();
    });

    it("doesn't bring back a pen purged meanwhile", () => {
        createPenRecord(newPen);
        rmSync(penPaths('fix-login').penFolder, { recursive: true });
        markPenUsed('fix-login');
        expect(existsSync(penPaths('fix-login').penFolder)).toBe(false);
    });

    it('lists every pen by name, and the ones whose record is unreadable', () => {
        createPenRecord({ ...newPen, name: 'b-pen' });
        createPenRecord({ ...newPen, name: 'a-pen' });
        mkdirSync(join(pensFolder(), 'broken'));
        writeFileSync(penPaths('broken').recordFile, '{');
        mkdirSync(join(pensFolder(), 'Not_A_Pen'));
        const { records, unreadable } = listPenRecords();
        expect(records.map((record) => record.name)).toEqual(['a-pen', 'b-pen']);
        expect(unreadable.map((entry) => entry.name)).toEqual(['broken']);
    });

    it('has no pens before the first one', () => {
        expect(listPenRecords()).toEqual({ records: [], unreadable: [] });
        expect(findPenRecord('nothing')).toBeUndefined();
    });

    it('refuses records from a newer pen', () => {
        const record = createPenRecord({ ...newPen, name: 'future' });
        writeFileSync(penPaths('future').recordFile, JSON.stringify({ ...record, version: 99 }));
        expect(() => findPenRecord('future')).toThrow('newer version');
    });
});
