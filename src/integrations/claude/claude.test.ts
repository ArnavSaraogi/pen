import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PenError } from '../../platform/errors/index.js';
import { chatsFolder, checkToken, environment, formatArguments, hasChat, identifyToken } from './claude.js';
import { ChatMode, TokenName } from './types.js';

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

describe("Claude's chats", () => {
    it('are kept per folder, with every character but letters and digits as -', () => {
        expect(chatsFolder({ claudeFolder: '/c', workspaceFolder: '/workspaces/pen-playground' })).toBe(
            '/c/projects/-workspaces-pen-playground',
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

describe('starting Claude', () => {
    it('skips permission prompts, and continues or picks a chat', () => {
        const base = ['--dangerously-skip-permissions', '--settings', '{"skipDangerousModePermissionPrompt":true}'];
        expect(formatArguments(ChatMode.New)).toEqual(base);
        expect(formatArguments(ChatMode.Continue)).toEqual([...base, '--continue']);
        expect(formatArguments(ChatMode.Pick)).toEqual([...base, '--resume']);
    });

    it("keeps Claude's state in the Claude folder, with its updater off", () => {
        expect(environment('/home/node')).toEqual({
            CLAUDE_CONFIG_DIR: '/home/node/.claude',
            DISABLE_AUTOUPDATER: '1',
        });
    });
});
