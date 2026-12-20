import { afterEach, describe, expect, it, vi } from 'vitest';
import { PenError } from '../../platform/errors/index.js';
import { readTokenAccount } from './github.js';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('readTokenAccount', () => {
    it("returns the token's account and when it expires", async () => {
        const headers = { 'github-authentication-token-expiration': '2027-01-01 00:00:00 UTC' };
        vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"login":"octocat"}', { headers })));
        expect(await readTokenAccount('ghp_x')).toEqual({ login: 'octocat', expires: '2027-01-01 00:00:00 UTC' });
    });

    it('says how to make a new token when GitHub refuses it', async () => {
        vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 401 })));
        const error = await readTokenAccount('ghp_x').catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(PenError);
        expect((error as PenError).message).toContain('GitHub refused the token (HTTP 401)');
        expect((error as PenError).hint).toContain('fine-grained');
    });
});
