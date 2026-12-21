import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { PenError } from '../../platform/errors/index.js';
import { configFile, configFolder } from '../../platform/paths/index.js';
import { findDotfiles, readConfig, writeConfig } from './config.js';

function writeConfigText(text: string) {
    mkdirSync(dirname(configFile()), { recursive: true });
    writeFileSync(configFile(), text);
}

beforeEach(() => {
    rmSync(configFolder(), { recursive: true, force: true });
});

describe('config.json', () => {
    it('means all defaults when missing', () => {
        expect(readConfig()).toEqual({});
        expect(findDotfiles({})).toBeUndefined();
    });

    it('reads every setting, with install.sh as the default install command', () => {
        writeConfigText(JSON.stringify({ dotfiles: { path: '~/dotfiles' }, maxRunning: 3 }));
        const config = readConfig();
        expect(config.maxRunning).toBe(3);
        expect(findDotfiles(config)).toEqual({ path: join(homedir(), 'dotfiles'), install: 'install.sh' });
    });

    it('writes what it reads back', () => {
        writeConfig({ dotfiles: { path: '~/dotfiles', install: 'setup.sh' } });
        expect(JSON.parse(readFileSync(configFile(), 'utf8'))).toEqual({
            dotfiles: { path: '~/dotfiles', install: 'setup.sh' },
        });
        expect(readConfig()).toEqual({ dotfiles: { path: '~/dotfiles', install: 'setup.sh' } });
    });

    it.each([
        ['{"maxrunning": 3}', 'unknown setting "maxrunning"'],
        ['{"maxRunning": 0}', '"maxRunning" should be a whole number'],
        ['{"maxRunning": "2"}', '"maxRunning" should be a whole number'],
        ['{"dotfiles": "~/dotfiles"}', '"dotfiles" should be an object'],
        ['{"dotfiles": {"path": "dotfiles"}}', '"dotfiles.path" should be an absolute path'],
        ['{"dotfiles": {"script": "x"}}', 'unknown setting "dotfiles.script"'],
        ['{"dotfiles": {"install": ""}}', '"dotfiles.install" should be a non-empty string'],
        ['[1]', 'expected a JSON object'],
        ['{', "isn't valid JSON"],
    ])('refuses %s, saying what is wrong and how to fix it', (text, message) => {
        writeConfigText(text);
        expect(() => readConfig()).toThrow(PenError);
        expect(() => readConfig()).toThrow(message);
    });
});
