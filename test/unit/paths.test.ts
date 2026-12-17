import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildLog, configDir, logFile, pensDir, secretsFile, stateDir } from '../../src/paths.js';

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
    expect(pensDir()).toBe('/x/data/pen/pens');
    expect(logFile()).toBe('/x/state/pen/pen.log');
    expect(buildLog('fix-login')).toBe('/x/state/pen/builds/fix-login.log');
  });

  it('falls back to the defaults when the variables are unset or relative', () => {
    delete process.env.XDG_CONFIG_HOME;
    process.env.XDG_STATE_HOME = 'relative/state';
    expect(configDir()).toBe(join(homedir(), '.config/pen'));
    expect(stateDir()).toBe(join(homedir(), '.local/state/pen'));
  });
});
