import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatDotfilesInstallCommand } from './start-pen-container.js';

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
