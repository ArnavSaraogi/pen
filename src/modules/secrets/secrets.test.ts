import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import * as claude from '../../integrations/claude/index.js';
import { PenError } from '../../platform/errors/index.js';
import { configFolder, secretsFile } from '../../platform/paths/index.js';
import { HIDDEN_TOKEN, hideTokens } from '../../platform/hide-tokens/index.js';
import {
    deleteSecret,
    findClaudeToken,
    isSecretsFileReadableByOthers,
    listSecretNames,
    readSecrets,
    saveSecret,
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

    it('refuses a value that is not a string', () => {
        mkdirSync(configFolder(), { recursive: true });
        writeFileSync(secretsFile(), JSON.stringify({ GH_TOKEN: 5 }));
        expect(() => readSecrets()).toThrow(PenError);
    });

    it("doesn't quote any of a file that isn't valid JSON", () => {
        mkdirSync(configFolder(), { recursive: true });
        writeFileSync(secretsFile(), '{ "GH_TOKEN": unquoted-value-789" }');
        expect(() => readSecrets()).toThrow(PenError);
        expect(() => readSecrets()).not.toThrow(/unquoted/);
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

describe('your own secrets', () => {
    const tokens = { GH_TOKEN: 'gh-value-123', CLAUDE_CODE_OAUTH_TOKEN: 'claude-value-123' };

    beforeEach(() => {
        writeSecrets(tokens);
    });

    it("are saved, replaced, listed and deleted without touching pen's tokens", () => {
        saveSecret({ name: 'STRIPE_API_KEY', value: 'first' });
        saveSecret({ name: 'STRIPE_API_KEY', value: 'second' });
        expect(readSecrets()).toEqual({ ...tokens, STRIPE_API_KEY: 'second' });
        expect(listSecretNames()).toEqual(['STRIPE_API_KEY']);
        deleteSecret('STRIPE_API_KEY');
        expect(readSecrets()).toEqual(tokens);
    });

    it.each(['', 'a\0b'])("can't have the value %j", (value) => {
        expect(() => {
            saveSecret({ name: 'STRIPE_API_KEY', value });
        }).toThrow(PenError);
        expect(readSecrets()).toEqual(tokens);
    });

    it.each(['GH_TOKEN', 'NO_SUCH_SECRET'])("can't be deleted when the name is %s", (name) => {
        expect(() => {
            deleteSecret(name);
        }).toThrow(PenError);
        expect(readSecrets()).toEqual(tokens);
    });
});
