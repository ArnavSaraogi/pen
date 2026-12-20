import { statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import * as claude from '../../integrations/claude/index.js';
import * as github from '../../integrations/github/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { expandHome } from '../../platform/paths/index.js';
import { readConfig, writeConfig } from '../config/index.js';
import { readSecrets, writeSecrets } from '../secrets/index.js';
import {
    AnswerKind,
    type CheckClaudeTokenAnswerParams,
    type CheckGitHubTokenAnswerParams,
    type CheckedAnswer,
    type ClaudeTokenAnswer,
    type DotfilesAnswer,
    type GitHubTokenAnswer,
    type WriteSetupAnswersParams,
    type WriteSetupAnswersResult,
} from './types.js';

export const REMOVE_DOTFILES_ANSWER = 'none';

export function checkClaudeTokenAnswer({
    text,
    current,
}: CheckClaudeTokenAnswerParams): CheckedAnswer<ClaudeTokenAnswer> {
    if (text === '') {
        return current
            ? { answer: { kind: AnswerKind.Keep } }
            : { problem: `pen needs a Claude token. ${claude.TOKEN_HELP}` };
    }
    const name = claude.identifyToken(text);
    if (name === undefined) return { problem: "That doesn't look like a Claude token (they start with sk-ant-)." };
    return { answer: { kind: AnswerKind.Replace, token: { name, value: text } } };
}

export function checkGitHubTokenAnswer({
    text,
    current,
}: CheckGitHubTokenAnswerParams): CheckedAnswer<GitHubTokenAnswer> {
    if (text === '') {
        return current !== undefined
            ? { answer: { kind: AnswerKind.Keep } }
            : { problem: `pen needs a GitHub token. ${github.TOKEN_HELP}` };
    }
    if (/\s/.test(text)) return { problem: "That doesn't look like a GitHub token (it has spaces in it)." };
    return { answer: { kind: AnswerKind.Replace, token: text } };
}

export function checkDotfilesAnswer(text: string): CheckedAnswer<DotfilesAnswer> {
    if (text === '') return { answer: { kind: AnswerKind.Keep } };
    if (text === REMOVE_DOTFILES_ANSWER) return { answer: { kind: AnswerKind.Remove } };
    const path = expandHome(text);
    if (!isAbsolute(path)) return { problem: 'Give the full path, or one starting with ~/.' };
    try {
        if (!statSync(path).isDirectory()) return { problem: `${text} isn't a folder.` };
    } catch {
        return { problem: `${text} doesn't exist.` };
    }
    return { answer: { kind: AnswerKind.Replace, path: text } };
}

function writeTokens({ claudeToken, githubToken }: Omit<WriteSetupAnswersParams, 'dotfiles'>): boolean {
    const secrets: Record<string, string> = { ...readSecrets() };
    const changed: string[] = [];
    switch (claudeToken.kind) {
        case AnswerKind.Keep:
            break;
        case AnswerKind.Replace:
            for (const name of claude.TOKEN_NAMES) Reflect.deleteProperty(secrets, name);
            secrets[claudeToken.token.name] = claudeToken.token.value;
            changed.push(claudeToken.token.name);
            break;
        default:
            return assertNever(claudeToken);
    }
    switch (githubToken.kind) {
        case AnswerKind.Keep:
            break;
        case AnswerKind.Replace:
            secrets[github.TOKEN_VARIABLE] = githubToken.token;
            changed.push(github.TOKEN_VARIABLE);
            break;
        default:
            return assertNever(githubToken);
    }
    if (changed.length === 0) return false;
    writeSecrets(secrets);
    writeLogEntry(`saved ${changed.join(' and ')} in secrets.json`);
    return true;
}

function writeDotfiles(dotfiles: DotfilesAnswer): boolean {
    const { dotfiles: current, ...rest } = readConfig();
    switch (dotfiles.kind) {
        case AnswerKind.Keep:
            return false;
        case AnswerKind.Replace:
            writeConfig({ ...rest, dotfiles: { ...current, path: dotfiles.path } });
            writeLogEntry(`set the dotfiles folder to ${dotfiles.path}`);
            return true;
        case AnswerKind.Remove:
            writeConfig(rest);
            writeLogEntry('removed the dotfiles folder');
            return true;
        default:
            return assertNever(dotfiles);
    }
}

export function writeSetupAnswers({
    claudeToken,
    githubToken,
    dotfiles,
}: WriteSetupAnswersParams): WriteSetupAnswersResult {
    const tokensChanged = writeTokens({ claudeToken, githubToken });
    const dotfilesChanged = writeDotfiles(dotfiles);
    return { changed: tokensChanged || dotfilesChanged };
}
