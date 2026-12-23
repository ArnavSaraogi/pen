import { beforeAll, describe, expect, it } from 'vitest';
import { runPen, runWithConfig, useRealSecrets, useStubClaude } from './helpers/index.js';

beforeAll(() => {
    useRealSecrets();
    useStubClaude();
});

describe('pen doctor', () => {
    it('succeeds when everything pen needs is there', () => {
        expect(runPen('doctor').status).toBe(0);
    });

    it('fails when something is wrong, and still checks the rest', async () => {
        await runWithConfig({
            config: { dotfiles: { path: '/no/such/folder' } },
            run: () => {
                const result = runPen('doctor');
                expect(result.status).toBe(1);
                expect(result.stdout).toContain('/no/such/folder');
                expect(result.stdout).toContain('GitHub token works');
                return Promise.resolve();
            },
        });
    });
});
