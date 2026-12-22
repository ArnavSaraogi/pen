import { afterEach, describe, expect, it, vi } from 'vitest';
import { TokenRefusedError, hasBranch, readRepository, readTokenAccount } from './github.js';

afterEach(() => {
    vi.unstubAllGlobals();
});

function answerWith({ body = '{}', ...init }: { body?: string; status?: number; headers?: Record<string, string> }) {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(body, init)));
}

const token = 'ghp_x';

describe('GitHub answers', () => {
    it("give the token's account and when it expires", async () => {
        const headers = { 'github-authentication-token-expiration': '2027-01-01 00:00:00 UTC' };
        answerWith({ body: '{"login":"octocat"}', headers });
        expect(await readTokenAccount(token)).toEqual({ login: 'octocat', expires: '2027-01-01 00:00:00 UTC' });
    });

    it.each([401, 403])('refuse the token with HTTP %i', async (status) => {
        answerWith({ status });
        await expect(readTokenAccount(token)).rejects.toThrow(TokenRefusedError);
    });

    it('tell a missing repo or branch from a failure', async () => {
        answerWith({ status: 404 });
        await expect(readRepository({ token, repo: 'o/r' })).rejects.toThrow("can't find o/r on GitHub");
        expect(await hasBranch({ token, repo: 'o/r', branch: 'b' })).toBe(false);
        answerWith({ status: 500 });
        await expect(hasBranch({ token, repo: 'o/r', branch: 'b' })).rejects.toThrow(
            'HTTP 500 when looking up branch b',
        );
    });

    it.each(['[]', 'not json', '{"full_name":1}'])('are checked: %s', async (body) => {
        answerWith({ body });
        await expect(readRepository({ token, repo: 'o/r' })).rejects.toThrow('GitHub\'s answer has no "full_name"');
    });
});
