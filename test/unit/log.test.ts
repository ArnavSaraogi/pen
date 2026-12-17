import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { LOG_LIMIT, logEvent, setInvocation } from '../../src/log.js';
import { logFile } from '../../src/paths.js';
import { HIDDEN, addSecret } from '../../src/run.js';

const token = 'log-test-token-abcdefghijklmnop';
addSecret(token);

beforeEach(() => {
  mkdirSync(dirname(logFile()), { recursive: true });
  writeFileSync(logFile(), '');
});

describe('pen.log', () => {
  it('records one line with the time and the command', () => {
    setInvocation(['new', 'pen-playground', 'fix-login']);
    logEvent('created pen fix-login', new Date('2026-12-17T10:00:00Z'));
    expect(readFileSync(logFile(), 'utf8')).toBe(
      '2026-12-17T10:00:00.000Z pen new pen-playground fix-login: created pen fix-login\n',
    );
  });

  it('keeps each event on one line', () => {
    logEvent('error: first\nsecond');
    expect(readFileSync(logFile(), 'utf8').trim().split('\n')).toHaveLength(1);
  });

  it('never records a token', () => {
    setInvocation(['setup']);
    logEvent(`error: bad token ${token}`);
    const text = readFileSync(logFile(), 'utf8');
    expect(text).toContain(HIDDEN);
    expect(text).not.toContain(token);
  });

  it('starts a new file at about 1 MB and keeps one older copy', () => {
    writeFileSync(logFile(), 'x'.repeat(LOG_LIMIT));
    writeFileSync(`${logFile()}.1`, 'oldest');
    logEvent('after the limit');
    expect(readFileSync(`${logFile()}.1`, 'utf8')).toBe('x'.repeat(LOG_LIMIT));
    expect(readFileSync(logFile(), 'utf8')).toMatch(/after the limit\n$/);
    expect(existsSync(`${logFile()}.2`)).toBe(false);
  });
});
