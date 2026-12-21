import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import * as claude from '../../integrations/claude/index.js';
import { PenError } from '../../platform/errors/index.js';
import { configFolder, secretsFile } from '../../platform/paths/index.js';
import { HIDDEN_TOKEN, hideTokens } from '../../platform/hide-tokens/index.js';
import {
    findClaudeToken,
    isSecretsFileReadableByOthers,
    readGitHubToken,
    readSecrets,
    writeSecrets,
} from './secrets.js';

beforeEach(() => {
    rmSync(configFolder(), { recursive: true, force: true });
});

describe('secrets.json', () => {
    it('is written readable only by you', () => {
        writeSecrets({ GH_TOKEN: 'secret-gh-value-123' });
        expect(statSync(secretsFile()).mode & 0o777).toBe(0o600);
        expect(statSync(configFolder()).mode & 0o777).toBe(0o700);
        expect(JSON.parse(readFileSync(secretsFile(), 'utf8'))).toEqual({ GH_TOKEN: 'secret-gh-value-123' });
        expect(isSecretsFileReadableByOthers()).toBe(false);
        chmodSync(secretsFile(), 0o644);
        expect(isSecretsFileReadableByOthers()).toBe(true);
    });

    it('hides every value it reads from output and logs', () => {
        mkdirSync(configFolder(), { recursive: true });
        writeFileSync(secretsFile(), JSON.stringify({ GH_TOKEN: 'read-back-value-456' }), { mode: 0o600 });
        expect(readSecrets().GH_TOKEN).toBe('read-back-value-456');
        expect(hideTokens('x read-back-value-456 y')).toBe(`x ${HIDDEN_TOKEN} y`);
    });

    it('says to run pen setup when the GitHub token is missing', () => {
        expect(() => readGitHubToken({})).toThrow("there's no GitHub token");
        try {
            readGitHubToken({});
        } catch (error) {
            expect((error as PenError).hint).toContain('pen setup');
        }
    });

    it('refuses a value that is not a string', () => {
        mkdirSync(configFolder(), { recursive: true });
        writeFileSync(secretsFile(), JSON.stringify({ GH_TOKEN: 5 }));
        expect(() => readSecrets()).toThrow(PenError);
        expect(() => readSecrets()).toThrow('"GH_TOKEN" should be a string');
    });

    it('finds the Claude token, the subscription token first', () => {
        expect(findClaudeToken({})).toBeUndefined();
        expect(findClaudeToken({ ANTHROPIC_API_KEY: 'sk-ant-api-1' })).toEqual({
            name: claude.TokenName.ApiKey,
            value: 'sk-ant-api-1',
        });
        expect(findClaudeToken({ ANTHROPIC_API_KEY: 'sk-ant-api-1', CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat-2' })).toEqual(
            {
                name: claude.TokenName.OauthToken,
                value: 'sk-ant-oat-2',
            },
        );
    });
});
