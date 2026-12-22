import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { configFolder, xdgStateFolder } from './paths.js';

const saved = { ...process.env };
afterEach(() => {
    process.env = { ...saved };
});

describe('paths', () => {
    it('falls back to the defaults when the variables are unset or relative', () => {
        delete process.env.XDG_CONFIG_HOME;
        process.env.XDG_STATE_HOME = 'relative/state';
        expect(configFolder()).toBe(join(homedir(), '.config/pen'));
        expect(xdgStateFolder()).toBe(join(homedir(), '.local/state/pen'));
    });
});
