import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    configFolder,
    expandHome,
    logFile,
    pensFolder,
    secretsFile,
    startLogsFolder,
    xdgStateFolder,
} from './paths.js';

const saved = { ...process.env };
afterEach(() => {
    process.env = { ...saved };
});

describe('paths', () => {
    it('uses the XDG variables when set', () => {
        process.env.XDG_CONFIG_HOME = '/x/config';
        process.env.XDG_DATA_HOME = '/x/data';
        process.env.XDG_STATE_HOME = '/x/state';
        expect(secretsFile()).toBe('/x/config/pen/secrets.json');
        expect(pensFolder()).toBe('/x/data/pen/pens');
        expect(logFile()).toBe('/x/state/pen/pen.log');
        expect(startLogsFolder()).toBe('/x/state/pen/start-logs');
    });

    it('falls back to the defaults when the variables are unset or relative', () => {
        delete process.env.XDG_CONFIG_HOME;
        process.env.XDG_STATE_HOME = 'relative/state';
        expect(configFolder()).toBe(join(homedir(), '.config/pen'));
        expect(xdgStateFolder()).toBe(join(homedir(), '.local/state/pen'));
    });

    it('expands a leading ~/', () => {
        expect(expandHome('~/dotfiles')).toBe(join(homedir(), 'dotfiles'));
        expect(expandHome('/abs/dotfiles')).toBe('/abs/dotfiles');
    });
});
