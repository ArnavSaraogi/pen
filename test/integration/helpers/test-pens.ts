import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll } from 'vitest';
import type { Config } from '../../../src/modules/config/index.js';
import { readSecrets, type Secrets } from '../../../src/modules/secrets/index.js';
import { configFile, secretsFile } from '../../../src/platform/paths/index.js';
import { deleteContainers } from './containers.js';
import { PLAYGROUND } from './playground.js';
import { useStubClaude } from './stub-claude.js';
import { PEN, formatPenCommand, openTerminal, type Terminal } from './terminal.js';

export function useRealSecrets(): Secrets {
    const real = process.env.PEN_TEST_REAL_SECRETS ?? '';
    if (!existsSync(real)) {
        throw new Error(`integration tests need the real tokens in ${real}: run \`pen setup\` first.`);
    }
    if (!existsSync(secretsFile())) {
        mkdirSync(dirname(secretsFile()), { recursive: true, mode: 0o700 });
        symlinkSync(real, secretsFile());
    }
    return readSecrets();
}

export function runPen(...args: string[]): SpawnSyncReturns<string> {
    return spawnSync('node', [PEN, ...args], { encoding: 'utf8' });
}

/** Runs with these settings, then goes back to none. */
export async function runWithConfig({ config, run }: { config: Config; run: () => Promise<void> }): Promise<void> {
    mkdirSync(dirname(configFile()), { recursive: true });
    writeFileSync(configFile(), JSON.stringify(config));
    try {
        await run();
    } finally {
        writeFileSync(configFile(), '{}');
    }
}

const INSTALL_DOTFILES = 'echo installed >> "$HOME/.dotfiles-installs"\necho "dotfiles installed"';

export function makeDotfiles(installScript = INSTALL_DOTFILES): string {
    const folder = mkdtempSync(join(tmpdir(), 'pen-dotfiles-'));
    writeFileSync(join(folder, 'install.sh'), `#!/bin/sh\n${installScript}\n`);
    chmodSync(join(folder, 'install.sh'), 0o755);
    return folder;
}

export interface TestPens {
    nameFor(label: string): string;
    openPen(...args: string[]): Terminal;
    createPen(name: string): Promise<Terminal>;
}

/** Gives a test file the real tokens and the stub Claude, and deletes its containers and terminals at the end. */
export function useTestPens(): TestPens {
    const suffix = Math.random().toString(36).slice(2, 7);
    const names: string[] = [];
    const terminals: Terminal[] = [];

    beforeAll(() => {
        useRealSecrets();
        useStubClaude();
    });
    afterAll(() => {
        for (const terminal of terminals) terminal.close();
        for (const name of names) deleteContainers(name);
    });

    const openPen = (...args: string[]): Terminal => {
        const terminal = openTerminal({
            session: `pen-test-${suffix}-${terminals.length}`,
            command: formatPenCommand(args),
        });
        terminals.push(terminal);
        return terminal;
    };
    return {
        nameFor: (label) => {
            const name = `test-${label}-${suffix}`;
            names.push(name);
            return name;
        },
        openPen,
        createPen: async (name) => {
            const terminal = openPen('new', PLAYGROUND, name, '--from', 'simple');
            await terminal.waitFor('stub claude is open');
            return terminal;
        },
    };
}
