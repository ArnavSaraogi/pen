import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PEN_USER } from '../../src/modules/base-image/index.js';
import { findPenContainer } from '../../src/modules/pen-containers/index.js';
import { PLAYGROUND_WORKSPACE, runDocker, runWithConfig, useTestPens } from './helpers/index.js';

const examples = join(import.meta.dirname, '..', '..', 'examples');
const pens = useTestPens();

describe('the example dotfiles', () => {
    it('install in a new pen, and installing again changes nothing', async () => {
        const dotfiles = join(mkdtempSync(join(tmpdir(), 'pen-dotfiles-')), 'dotfiles');
        cpSync(join(examples, 'dotfiles'), dotfiles, { recursive: true });
        const name = pens.nameFor('ex');
        await runWithConfig({
            config: { dotfiles: { path: dotfiles } },
            run: async () => {
                const terminal = await pens.createPen(name);
                expect(terminal.readScreen()).toContain('installing your dotfiles...');
            },
        });

        const container = (await findPenContainer(name))?.id ?? '';
        const runInPen = (script: string): string =>
            runDocker('exec', '-e', `CLAUDE_CONFIG_DIR=${PEN_USER.home}/.claude`, container, 'sh', '-c', script);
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
