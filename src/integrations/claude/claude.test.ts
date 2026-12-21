import { afterEach, describe, expect, it, vi } from 'vitest';
import { PenError } from '../../platform/errors/index.js';
import { checkToken, identifyToken } from './claude.js';
import { TokenName } from './types.js';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('Claude tokens', () => {
    it('tells a subscription token from an API key by its shape', () => {
        expect(identifyToken('sk-ant-oat01-abc')).toBe(TokenName.OauthToken);
        expect(identifyToken('sk-ant-api03-abc')).toBe(TokenName.ApiKey);
        expect(identifyToken('ghp_abc')).toBeUndefined();
    });

    it('sends a subscription token as a bearer token, and an API key as x-api-key', async () => {
        const fetch = vi.fn(() => Promise.resolve(new Response('{}')));
        vi.stubGlobal('fetch', fetch);
        await checkToken({ name: TokenName.OauthToken, value: 'sk-ant-oat-x' });
        await checkToken({ name: TokenName.ApiKey, value: 'sk-ant-api-y' });
        const headers = fetch.mock.calls.map(
            (call: unknown[]) => (call[1] as { headers: Record<string, string> }).headers,
        );
        expect(headers[0]).toMatchObject({ authorization: 'Bearer sk-ant-oat-x' });
        expect(headers[1]).toMatchObject({ 'x-api-key': 'sk-ant-api-y' });
    });

    it('says how to get a new token when the API refuses it', async () => {
        vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 401 })));
        const check = checkToken({ name: TokenName.OauthToken, value: 'sk-ant-oat-x' });
        const error = await check.catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(PenError);
        expect((error as PenError).message).toContain('refused the Claude token (HTTP 401)');
        expect((error as PenError).hint).toContain('setup-token');
    });
});
