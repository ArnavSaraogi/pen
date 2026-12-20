import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkDotfiles, checkTokens, isVersionAtLeast } from './check-pen-setup.js';
import { CheckStatus } from './types.js';

describe('pen doctor', () => {
    it('compares versions', () => {
        expect(isVersionAtLeast({ version: '2.53.0', minimum: '2.36' })).toBe(true);
        expect(isVersionAtLeast({ version: '2.36', minimum: '2.36' })).toBe(true);
        expect(isVersionAtLeast({ version: '2.35.9', minimum: '2.36' })).toBe(false);
        expect(isVersionAtLeast({ version: '22.12.0', minimum: '22.12' })).toBe(true);
        expect(isVersionAtLeast({ version: '22.9.0', minimum: '22.12' })).toBe(false);
    });

    it('reports missing tokens without calling out', async () => {
        const results = await checkTokens({ config: {}, secrets: {} });
        expect(results.map((result) => result.status)).toEqual([CheckStatus.Failure, CheckStatus.Failure]);
        expect(results[0]?.message).toBe('no GitHub token');
        expect(results[1]?.fix).toContain('claude setup-token');
    });

    it('warns that pens get plain Claude without dotfiles', async () => {
        const [result] = await checkDotfiles({ config: {}, secrets: {} });
        expect(result?.status).toBe(CheckStatus.Warning);
        expect(result?.message).toContain('plain Claude');
    });

    it('checks the dotfiles folder and its install script', async () => {
        const folder = mkdtempSync(join(tmpdir(), 'pen-dotfiles-'));
        const config = { dotfiles: { path: folder } };
        expect((await checkDotfiles({ config, secrets: {} }))[0]?.message).toContain('has no install.sh');

        writeFileSync(join(folder, 'install.sh'), '#!/bin/sh\n');
        chmodSync(join(folder, 'install.sh'), 0o644);
        expect((await checkDotfiles({ config, secrets: {} }))[0]?.message).toContain("isn't executable");

        chmodSync(join(folder, 'install.sh'), 0o755);
        expect((await checkDotfiles({ config, secrets: {} }))[0]?.status).toBe(CheckStatus.Ok);

        const missing = { dotfiles: { path: join(folder, 'nope') } };
        expect((await checkDotfiles({ config: missing, secrets: {} }))[0]?.message).toContain("doesn't exist");

        mkdirSync(join(folder, 'sub'));
        const custom = { dotfiles: { path: folder, install: 'make install' } };
        expect((await checkDotfiles({ config: custom, secrets: {} }))[0]?.status).toBe(CheckStatus.Ok);
    });
});
