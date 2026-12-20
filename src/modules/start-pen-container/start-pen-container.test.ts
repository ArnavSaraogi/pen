import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { determineUser, formatDotfilesInstallCommand } from './start-pen-container.js';

describe('the user Claude runs as', () => {
    it('is the last remoteUser, else containerUser, else the image user', () => {
        expect(
            determineUser({ metadata: [{ remoteUser: 'vscode' }, {}, { remoteUser: 'node' }], imageUser: 'root' }),
        ).toBe('node');
        expect(determineUser({ metadata: [{ containerUser: 'app' }], imageUser: 'root' })).toBe('app');
        expect(determineUser({ metadata: [{ containerUser: 'app' }, { remoteUser: 'node' }], imageUser: 'root' })).toBe(
            'node',
        );
        expect(determineUser({ metadata: [], imageUser: 'www-data' })).toBe('www-data');
        expect(determineUser({ metadata: [], imageUser: '' })).toBe('root');
        expect(determineUser({ metadata: { remoteUser: 'single' }, imageUser: '' })).toBe('single');
        expect(determineUser({ metadata: [], imageUser: '1000:1000' })).toBe('1000');
    });
});

describe('the dotfiles install command', () => {
    it('runs a script in the folder as ./script, and anything else as given', () => {
        const folder = mkdtempSync(join(tmpdir(), 'pen-dotfiles-'));
        writeFileSync(join(folder, 'install.sh'), '#!/bin/sh\n');
        chmodSync(join(folder, 'install.sh'), 0o755);
        expect(formatDotfilesInstallCommand({ path: folder, install: 'install.sh' })).toBe('./install.sh');
        expect(formatDotfilesInstallCommand({ path: folder, install: 'install.sh --minimal' })).toBe(
            './install.sh --minimal',
        );
        expect(formatDotfilesInstallCommand({ path: folder, install: 'make install' })).toBe('make install');
    });
});
