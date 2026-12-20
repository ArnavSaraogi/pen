import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readConfig } from '../../modules/config/index.js';
import { readSecrets } from '../../modules/secrets/index.js';
import { configFolder, logFile } from '../../platform/paths/index.js';
import type { Prompter } from '../terminal/index.js';
import { runSetup } from './setup.js';

const oauth = 'sk-ant-oat01-' + 'o'.repeat(40);
const apiKey = 'sk-ant-api03-' + 'a'.repeat(40);
const github = 'github_pat_' + 'g'.repeat(40);

function scriptedPrompter(answers: string[]): Prompter & { readonly questions: string[] } {
    const questions: string[] = [];
    const ask = (question: string) => {
        questions.push(question);
        const answer = answers.shift();
        return answer === undefined ? Promise.reject(new Error(`no answer for: ${question}`)) : Promise.resolve(answer);
    };
    return { isInteractive: false, questions, ask, askHidden: ask, close: () => undefined };
}

let stderr = '';
beforeEach(() => {
    rmSync(configFolder(), { recursive: true, force: true });
    stderr = '';
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
        stderr += String(chunk);
        return true;
    });
});
afterEach(() => {
    vi.restoreAllMocks();
});

describe('pen setup', () => {
    it('saves both tokens, and no dotfiles when skipped', async () => {
        await runSetup(scriptedPrompter([oauth, github, '']));
        expect(readSecrets()).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: oauth, GH_TOKEN: github });
        expect(readConfig()).toEqual({});
        expect(stderr).toContain('pen doctor');
    });

    it('never shows or logs a token', async () => {
        await runSetup(scriptedPrompter([oauth, github, '']));
        expect(stderr).not.toContain(oauth);
        expect(stderr).not.toContain(github);
        const log = readFileSync(logFile(), 'utf8');
        expect(log).toContain('saved CLAUDE_CODE_OAUTH_TOKEN and GH_TOKEN in secrets.json');
        expect(log).not.toContain(oauth);
    });

    it('keeps current tokens on Enter, and replaces the Claude token with an API key', async () => {
        await runSetup(scriptedPrompter([oauth, github, '']));
        const prompter = scriptedPrompter(['', '', '']);
        await runSetup(prompter);
        expect(prompter.questions[0]).toContain('press Enter to keep it');
        expect(readSecrets()).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: oauth, GH_TOKEN: github });
        expect(stderr).toContain('Nothing changed.');

        await runSetup(scriptedPrompter([apiKey, '', '']));
        expect(readSecrets()).toEqual({ ANTHROPIC_API_KEY: apiKey, GH_TOKEN: github });
    });

    it('requires both tokens the first time', async () => {
        await expect(runSetup(scriptedPrompter(['', github, '']))).rejects.toThrow('pen needs a Claude token');
        await expect(runSetup(scriptedPrompter([oauth, '', '']))).rejects.toThrow('pen needs a GitHub token');
    });

    it("refuses something that isn't a Claude token", async () => {
        await expect(runSetup(scriptedPrompter(['hello', github, '']))).rejects.toThrow(
            "doesn't look like a Claude token",
        );
    });

    it('saves a dotfiles folder that exists, and removes it with "none"', async () => {
        const folder = mkdtempSync(join(tmpdir(), 'pen-dotfiles-'));
        await runSetup(scriptedPrompter([oauth, github, folder]));
        expect(readConfig()).toEqual({ dotfiles: { path: folder } });
        await runSetup(scriptedPrompter(['', '', 'none']));
        expect(readConfig()).toEqual({});
        await expect(runSetup(scriptedPrompter(['', '', '/no/such/folder']))).rejects.toThrow("doesn't exist");
    });
});
