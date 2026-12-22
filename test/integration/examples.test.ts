import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as devcontainer from '../../src/integrations/devcontainer/index.js';
import { PEN_USER } from '../../src/modules/base-image/index.js';
import { findMainContainer } from '../../src/modules/pen-docker-objects/index.js';
import { configFile } from '../../src/platform/paths/index.js';
import { PLAYGROUND, PLAYGROUND_WORKSPACE, deleteLabelled, useRealSecrets, useStubTools } from './helpers.js';
import { openTerminal, type Terminal } from './terminal.js';

const examples = join(import.meta.dirname, '..', '..', 'examples');
const name = `test-ex-${Math.random().toString(36).slice(2, 7)}`;
let terminal: Terminal | undefined;

beforeAll(async () => {
    useRealSecrets();
    await useStubTools();
});
afterAll(() => {
    terminal?.close();
    deleteLabelled(name);
});

describe('the example devcontainer configs', () => {
    it.each([
        ['image', 'image'],
        ['compose', 'dockerComposeFile'],
    ])('%s is a config the devcontainer CLI reads', async (example, key) => {
        const { configuration } = await devcontainer.readRepoConfiguration({
            workspaceFolder: join(examples, example),
            composeProjectName: 'pen-test-examples',
        });
        expect(configuration[key]).toBeDefined();
        expect(configuration.remoteUser).toBe('node');
    });
});

describe('the example dotfiles', () => {
    it('install in a new pen, and installing again changes nothing', async () => {
        const dotfiles = join(mkdtempSync(join(tmpdir(), 'pen-dotfiles-')), 'dotfiles');
        cpSync(join(examples, 'dotfiles'), dotfiles, { recursive: true });
        writeFileSync(configFile(), JSON.stringify({ dotfiles: { path: dotfiles } }));

        terminal = openTerminal({
            session: `pen-test-${name}`,
            penArgs: ['new', PLAYGROUND, name, '--from', 'simple'],
        });
        expect(await terminal.waitFor('stub claude is open')).toContain('installing your dotfiles...');

        const container = (await findMainContainer(name))?.id ?? '';
        const runInPen = (script: string): string =>
            execFileSync(
                'docker',
                ['exec', '-e', `CLAUDE_CONFIG_DIR=${PEN_USER.home}/.claude`, container, 'sh', '-c', script],
                { encoding: 'utf8' },
            ).trim();
        expect(runInPen('readlink ~/.gitconfig')).toBe(`${PEN_USER.home}/dotfiles/gitconfig`);
        expect(runInPen('readlink ~/.claude/CLAUDE.md')).toBe(`${PEN_USER.home}/dotfiles/claude/CLAUDE.md`);
        expect(
            runInPen(
                'test -f ~/.claude/settings.json && ! test -L ~/.claude/settings.json && cat ~/.claude/settings.json',
            ),
        ).toContain('"model"');
        expect(runInPen(`cd ${PLAYGROUND_WORKSPACE} && git config user.name`)).toBe('Your Name');
        expect(runInPen('grep -c bashrc.mine ~/.bashrc')).toBe('1');

        runInPen('echo "{}" > ~/.claude/settings.json && cd ~/dotfiles && ./install.sh');
        expect(runInPen('grep -c bashrc.mine ~/.bashrc')).toBe('1');
        expect(runInPen('cat ~/.claude/settings.json')).toBe('{}');
        const alias = spawnSync('docker', ['exec', container, 'bash', '-ic', 'alias gs'], {
            encoding: 'utf8',
        });
        expect(alias.stdout).toContain('git status --short');
    }, 600_000);
});
