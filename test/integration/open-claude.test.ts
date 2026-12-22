import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as git from '../../src/integrations/git/index.js';
import {
    isClaudeRunning,
    stopClaude,
    ChatMode,
    OpenClaudeStep,
    openClaude,
} from '../../src/modules/claude-in-pen/index.js';
import { PEN_USER } from '../../src/modules/base-image/index.js';
import { cloneFolder, createPenRecord, penPaths } from '../../src/modules/pen-records/index.js';
import { HELPER_PATH } from '../../src/modules/tools-volume/index.js';
import { runInPen } from '../../src/modules/run-in-pen/index.js';
import { readGitHubToken, type Secrets } from '../../src/modules/secrets/index.js';
import { startPenContainer, type StartedContainer } from '../../src/modules/start-pen-container/index.js';
import { PLAYGROUND, PLAYGROUND_WORKSPACE, deleteContainers, useRealSecrets, useStubTools } from './helpers.js';

const name = `test-open-${Math.random().toString(36).slice(2, 7)}`;
let secrets: Secrets;
let started: StartedContainer;

beforeAll(async () => {
    secrets = useRealSecrets();
    await useStubTools();
    const record = createPenRecord({ name, repo: PLAYGROUND, startBranch: 'simple' });
    await git.cloneRepository({
        token: readGitHubToken(secrets),
        repo: PLAYGROUND,
        branch: 'simple',
        folder: cloneFolder(record),
    });
    started = await startPenContainer({ record, config: {}, secrets, onProgress: () => undefined });
}, 600_000);
afterAll(() => {
    deleteContainers(name);
});

interface StubCall {
    readonly args: string[];
    readonly cwd: string;
    readonly env: Record<string, string>;
}

function readStubCalls(): StubCall[] {
    return readFileSync(join(penPaths(name).claudeFolder, 'stub-calls.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as StubCall);
}

async function open(chatMode: ChatMode): Promise<{ exitCode: number; steps: OpenClaudeStep[] }> {
    const steps: OpenClaudeStep[] = [];
    const exitCode = await openClaude({
        started,
        chatMode,
        signal: new AbortController().signal,
        onProgress: ({ step }) => steps.push(step),
    });
    return { exitCode, steps };
}

describe('opening Claude (the stub) in a pen', () => {
    it('starts it in the clone, through the helper, without permission prompts, with its folder and the tokens', async () => {
        expect(await open(ChatMode.New)).toEqual({ exitCode: 0, steps: [OpenClaudeStep.Opening] });
        const [call] = readStubCalls();
        expect(call?.cwd).toBe(PLAYGROUND_WORKSPACE);
        expect(call?.args).toEqual([
            '--dangerously-skip-permissions',
            '--settings',
            '{"skipDangerousModePermissionPrompt":true}',
        ]);
        expect(call?.env.CLAUDE_CONFIG_DIR).toBe(`${PEN_USER.home}/.claude`);
        expect(call?.env.DISABLE_AUTOUPDATER).toBe('1');
        expect(call?.env.GH_TOKEN).toBe('[set]');
    }, 120_000);

    it('starts a new chat when there is none to continue, and continues one when there is', async () => {
        expect((await open(ChatMode.Continue)).steps).toEqual([OpenClaudeStep.Opening]);
        expect(readStubCalls().at(-1)?.args).not.toContain('--continue');

        writeFileSync(join(cloneFolder({ name, repo: PLAYGROUND }), '.stub-chat'), '');
        await open(ChatMode.New);
        expect((await open(ChatMode.Continue)).steps).toEqual([OpenClaudeStep.Opening]);
        expect(readStubCalls().at(-1)?.args).toContain('--continue');
        expect((await open(ChatMode.Pick)).steps).toEqual([OpenClaudeStep.Opening]);
        expect(readStubCalls().at(-1)?.args).toContain('--resume');
    }, 120_000);

    it('refuses to open a second Claude, and the helper can tell it runs and stop it', async () => {
        const background = runInPen({
            target: started,
            command: ['sh', '-c', `nohup ${HELPER_PATH} run sleep 60 >/dev/null 2>&1 &`],
        });
        await background;
        expect(await isClaudeRunning(started.containerId)).toBe(true);
        await expect(open(ChatMode.New)).rejects.toThrow(`Claude is already open for ${name} in another terminal.`);
        await stopClaude(started.containerId);
        expect(await isClaudeRunning(started.containerId)).toBe(false);
    }, 120_000);
});
