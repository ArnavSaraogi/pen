import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { checkDotfiles, findDotfiles, findDotfilesFolderProblem, formatInstallCommand } from './dotfiles.js';
import type { Dotfiles } from './types.js';

let folder: string;

beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'pen-dotfiles-'));
});

function writeScript(name: string): void {
    writeFileSync(join(folder, name), '#!/bin/sh\n');
    chmodSync(join(folder, name), 0o755);
}

describe('the dotfiles setting', () => {
    it('defaults to install.sh, and is nothing without a folder', () => {
        expect(findDotfiles({ dotfiles: { path: '~/dotfiles' } })).toEqual({
            path: join(homedir(), 'dotfiles'),
            install: 'install.sh',
        });
        expect(findDotfiles({})).toBeUndefined();
        expect(findDotfiles({ dotfiles: { install: 'make' } })).toBeUndefined();
    });
});

describe('the dotfiles install command', () => {
    it.each([
        ['install.sh', './install.sh'],
        ['setup --minimal', './setup --minimal'],
        ['scripts/install.sh', 'scripts/install.sh'],
        ['make install', 'make install'],
        ['/bin/bash install.sh', '/bin/bash install.sh'],
    ])('runs %s as %s', (install, command) => {
        writeScript('setup');
        expect(formatInstallCommand({ path: folder, install })).toBe(command);
    });
});

describe('dotfiles problems', () => {
    it('finds a folder that is missing, relative or a file', () => {
        writeScript('file');
        expect(findDotfilesFolderProblem(folder)).toBeUndefined();
        expect(findDotfilesFolderProblem(join(folder, 'nope'))).toContain("doesn't exist");
        expect(findDotfilesFolderProblem(join(folder, 'file'))).toContain("isn't a folder");
        expect(findDotfilesFolderProblem('relative/folder')).toBe('Give the full path, or one starting with ~/.');
    });

    it('refuses a missing folder, and a script that is missing or not executable', () => {
        const check = (dotfiles: Partial<Dotfiles>) => () => {
            checkDotfiles({ path: folder, install: 'install.sh', ...dotfiles });
        };
        expect(check({ path: join(folder, 'nope') })).toThrow("nope doesn't exist");
        expect(check({})).toThrow("install.sh doesn't exist");
        expect(check({ install: 'scripts/install.sh' })).toThrow("scripts/install.sh doesn't exist");

        writeFileSync(join(folder, 'install.sh'), '#!/bin/sh\n', { mode: 0o644 });
        expect(check({})).toThrow("isn't executable");
    });

    it('accepts an executable script, and any command', () => {
        writeScript('install.sh');
        mkdirSync(join(folder, 'make'));
        for (const install of ['install.sh', 'install.sh --minimal', 'make install', '/bin/bash install.sh']) {
            expect(() => {
                checkDotfiles({ path: folder, install });
            }).not.toThrow();
        }
    });
});
