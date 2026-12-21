import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logFile } from '../paths/index.js';
import { HIDDEN_TOKEN, addTokenToHide } from '../hide-tokens/index.js';
import { LOG_LIMIT_BYTES, setLogCommandLine, writeLogEntry } from './log.js';

const token = 'log-test-token-abcdefghijklmnop';
addTokenToHide(token);

beforeEach(() => {
    mkdirSync(dirname(logFile()), { recursive: true });
    writeFileSync(logFile(), '');
});
afterEach(() => {
    vi.useRealTimers();
});

describe('pen.log', () => {
    it('records one line with the time and the command', () => {
        vi.useFakeTimers({ now: new Date('2026-12-17T10:00:00Z'), toFake: ['Date'] });
        setLogCommandLine(['new', 'pen-playground', 'fix-login']);
        writeLogEntry('created pen fix-login');
        expect(readFileSync(logFile(), 'utf8')).toBe(
            '2026-12-17T10:00:00.000Z pen new pen-playground fix-login: created pen fix-login\n',
        );
    });

    it('keeps each entry on one line', () => {
        writeLogEntry('error: first\nsecond');
        expect(readFileSync(logFile(), 'utf8').trim().split('\n')).toHaveLength(1);
    });

    it('never records a token', () => {
        setLogCommandLine(['setup']);
        writeLogEntry(`error: bad token ${token}`);
        const text = readFileSync(logFile(), 'utf8');
        expect(text).toContain(HIDDEN_TOKEN);
        expect(text).not.toContain(token);
    });

    it('starts a new file at about 1 MB and keeps one older copy', () => {
        writeFileSync(logFile(), 'x'.repeat(LOG_LIMIT_BYTES));
        writeFileSync(`${logFile()}.1`, 'oldest');
        writeLogEntry('after the limit');
        expect(readFileSync(`${logFile()}.1`, 'utf8')).toBe('x'.repeat(LOG_LIMIT_BYTES));
        expect(readFileSync(logFile(), 'utf8')).toMatch(/after the limit\n$/);
        expect(existsSync(`${logFile()}.2`)).toBe(false);
    });
});
