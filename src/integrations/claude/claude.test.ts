import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TokenRefusedError, chatsFolder, checkToken, hasChat, identifyToken } from './claude.js';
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

    it('says when the API refuses a token', async () => {
        vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 401 })));
        const check = checkToken({ name: TokenName.OauthToken, value: 'sk-ant-oat-x' });
        await expect(check).rejects.toThrow(TokenRefusedError);
    });
});

describe("Claude's chats", () => {
    it('are kept per folder, with every character but letters and digits as -', () => {
        expect(chatsFolder({ claudeFolder: '/c', workspaceFolder: '/workspaces/myapp' })).toBe(
            '/c/projects/-workspaces-myapp',
        );
        expect(chatsFolder({ claudeFolder: '/c', workspaceFolder: '/workspaces/my_app.v2' })).toBe(
            '/c/projects/-workspaces-my-app-v2',
        );
    });

    it('count only when a chat file is there', () => {
        const claudeFolder = mkdtempSync(join(tmpdir(), 'pen-chats-'));
        const workspaceFolder = '/workspaces/app';
        const chats = chatsFolder({ claudeFolder, workspaceFolder });
        expect(hasChat({ claudeFolder, workspaceFolder })).toBe(false);
        mkdirSync(join(chats, 'memory'), { recursive: true });
        expect(hasChat({ claudeFolder, workspaceFolder })).toBe(false);
        writeFileSync(join(chats, '22f098f2.jsonl'), '{}\n');
        expect(hasChat({ claudeFolder, workspaceFolder })).toBe(true);
        expect(hasChat({ claudeFolder, workspaceFolder: '/workspaces/other' })).toBe(false);
    });
});
