import { statSync } from 'node:fs';
import * as claude from '../../integrations/claude/index.js';
import * as github from '../../integrations/github/index.js';
import { PenError } from '../../platform/errors/index.js';
import { findJsonFile, isJsonObject, writeFileAtomically } from '../../platform/json-file/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { secretsFile } from '../../platform/paths/index.js';
import { addTokenToHide } from '../../platform/hide-tokens/index.js';
import { checkIsNotPenToken, checkNewSecretName, isPenToken } from './secret-name.js';
import type { SaveSecretParams, Secrets } from './types.js';

export const CLAUDE_TOKEN_HELP = 'Run `claude setup-token` on any machine where you use Claude, then `pen setup`.';
export const GITHUB_TOKEN_HELP =
    'Make a fine-grained token at https://github.com/settings/personal-access-tokens/new with read and write on Contents and Pull requests (and Workflows, if agents might edit GitHub Actions files), then run `pen setup`.';

const FIX_FILE_HINT =
    'Fix the file by hand (check the quotes and commas), or delete it and run `pen setup` to start over.';

export function readSecrets(): Secrets {
    const file = secretsFile();
    const raw = findJsonFile({ file, fixHint: FIX_FILE_HINT });
    if (raw === undefined) return {};
    if (!isJsonObject(raw)) {
        throw new PenError({
            message: `${file} should be a JSON object of token names to values.`,
            hint: FIX_FILE_HINT,
        });
    }
    const secrets: Record<string, string> = {};
    for (const [name, value] of Object.entries(raw)) {
        if (typeof value !== 'string')
            throw new PenError({ message: `${file}: "${name}" should be a string.`, hint: FIX_FILE_HINT });
        addTokenToHide(value);
        secrets[name] = value;
    }
    return secrets;
}

export function writeSecrets(secrets: Secrets): void {
    for (const value of Object.values(secrets)) addTokenToHide(value);
    writeFileAtomically({ file: secretsFile(), text: `${JSON.stringify(secrets, null, 2)}\n`, mode: 0o600 });
}

export function listSecretNames(): readonly string[] {
    return Object.keys(readSecrets()).filter((name) => !isPenToken(name));
}

export function saveSecret({ name, value }: SaveSecretParams): void {
    checkNewSecretName(name);
    if (value === '') throw new PenError({ message: 'the value is empty; nothing was saved.' });
    if (value.includes('\0')) {
        throw new PenError({
            message: "the value is binary, which an environment variable can't hold; nothing was saved.",
            hint: 'Encode it as text first, for example with `base64`.',
        });
    }
    writeSecrets({ ...readSecrets(), [name]: value });
    writeLogEntry(`saved ${name} in secrets.json`);
}

export function deleteSecret(name: string): void {
    checkIsNotPenToken(name);
    const { [name]: value, ...rest } = readSecrets();
    if (value === undefined) {
        throw new PenError({
            message: "there's no secret with that name.",
            hint: 'Run `pen secrets ls` to see the names.',
        });
    }
    writeSecrets(rest);
    writeLogEntry(`deleted ${name} from secrets.json`);
}

export function findGitHubToken(secrets: Secrets): string | undefined {
    return secrets[github.TOKEN_VARIABLE];
}

export function readGitHubToken(secrets: Secrets): string {
    const token = findGitHubToken(secrets);
    if (token === undefined) {
        throw new PenError({
            message: `there's no GitHub token in ${secretsFile()}.`,
            hint: 'Run `pen setup` to add one.',
        });
    }
    return token;
}

export function findClaudeToken(secrets: Secrets): claude.Token | undefined {
    for (const name of claude.TOKEN_NAMES) {
        const value = secrets[name];
        if (value !== undefined && value !== '') return { name, value };
    }
    return undefined;
}

export function readClaudeToken(secrets: Secrets): claude.Token {
    const token = findClaudeToken(secrets);
    if (token === undefined) {
        throw new PenError({
            message: `there's no ${claude.NAME} token in ${secretsFile()}.`,
            hint: CLAUDE_TOKEN_HELP,
        });
    }
    return token;
}

export function isSecretsFileReadableByOthers(): boolean {
    try {
        return (statSync(secretsFile()).mode & 0o077) !== 0;
    } catch {
        return false;
    }
}
