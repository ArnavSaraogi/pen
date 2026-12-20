import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as claude from '../../integrations/claude/index.js';
import { checkClaudeTokenAnswer, checkDotfilesAnswer, checkGitHubTokenAnswer } from './set-up-pen.js';
import { AnswerKind } from './types.js';

const current = { name: claude.TokenName.OauthToken, value: 'sk-ant-oat-current' };

describe('setup answers', () => {
    it('keeps a token on an empty answer only when there is one', () => {
        expect(checkClaudeTokenAnswer({ text: '', current })).toEqual({ answer: { kind: AnswerKind.Keep } });
        expect(checkClaudeTokenAnswer({ text: '', current: undefined })).toHaveProperty('problem');
        expect(checkGitHubTokenAnswer({ text: '', current: 'ghp_x' })).toEqual({ answer: { kind: AnswerKind.Keep } });
        expect(checkGitHubTokenAnswer({ text: '', current: undefined })).toHaveProperty('problem');
    });

    it('puts a Claude token in the variable its shape calls for', () => {
        expect(checkClaudeTokenAnswer({ text: 'sk-ant-api03-x', current: undefined })).toEqual({
            answer: { kind: AnswerKind.Replace, token: { name: claude.TokenName.ApiKey, value: 'sk-ant-api03-x' } },
        });
    });

    it('refuses a GitHub token with spaces in it', () => {
        expect(checkGitHubTokenAnswer({ text: 'ghp_x y', current: undefined })).toHaveProperty('problem');
    });

    it('takes a dotfiles folder that exists, "none" to remove it, and Enter to keep it', () => {
        const folder = mkdtempSync(join(tmpdir(), 'pen-dotfiles-'));
        writeFileSync(join(folder, 'file'), '');
        expect(checkDotfilesAnswer(folder)).toEqual({ answer: { kind: AnswerKind.Replace, path: folder } });
        expect(checkDotfilesAnswer('none')).toEqual({ answer: { kind: AnswerKind.Remove } });
        expect(checkDotfilesAnswer('')).toEqual({ answer: { kind: AnswerKind.Keep } });
        expect(checkDotfilesAnswer('relative/folder')).toEqual({
            problem: 'Give the full path, or one starting with ~/.',
        });
        expect(checkDotfilesAnswer(join(folder, 'file'))).toHaveProperty('problem');
    });
});
