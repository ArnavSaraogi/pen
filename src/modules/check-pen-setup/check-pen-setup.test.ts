import { describe, expect, it } from 'vitest';
import { checkDotfilesSetup, checkTokens, isVersionAtLeast } from './check-pen-setup.js';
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

    it('warns without a dotfiles folder, and reports one with a problem', () => {
        const [none] = checkDotfilesSetup({ config: {}, secrets: {} });
        expect(none?.status).toBe(CheckStatus.Warning);
        const [missing] = checkDotfilesSetup({ config: { dotfiles: { path: '/no/such/folder' } }, secrets: {} });
        expect(missing?.status).toBe(CheckStatus.Failure);
        expect(missing?.message).toBe("dotfiles: /no/such/folder doesn't exist.");
    });
});
