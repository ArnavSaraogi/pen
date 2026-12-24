import { afterAll, beforeAll, describe, it } from 'vitest';
import { createPenRecord } from '../../src/modules/pen-records/index.js';
import { saveSecret } from '../../src/modules/secrets/index.js';
import { PEN, openTerminal, type Terminal } from './helpers/index.js';

let zsh: Terminal;

beforeAll(() => {
    createPenRecord({ name: 'old-idea', repo: 'me/app', startBranch: 'main' });
    saveSecret({ name: 'STRIPE_API_KEY', value: 'test-value-111' });
    zsh = openTerminal({ session: `pen-test-completion-${process.pid}`, command: 'zsh -f' });
    zsh.typeLine(`pen() { node ${PEN} "$@" }; autoload -Uz compinit && compinit -D; eval "$(pen completion)"`);
});

afterAll(() => {
    zsh.close();
});

function pressTabAfter(typed: string): void {
    zsh.pressKeys('C-u');
    zsh.typeLine('clear');
    zsh.pressKeys('-l', typed);
    zsh.pressKeys('Tab');
}

describe('tab completion in zsh', () => {
    it('completes a command, and the name of a pen', async () => {
        pressTabAfter('pen comp');
        await zsh.waitFor(/% pen completion/);
        pressTabAfter('pen resume old');
        await zsh.waitFor(/% pen resume old-idea/);
    }, 20_000);

    it('completes the name of a secret', async () => {
        pressTabAfter('pen secrets rm STR');
        await zsh.waitFor(/% pen secrets rm STRIPE_API_KEY/);
    }, 20_000);

    it('lists the options of a command', async () => {
        pressTabAfter('pen rm old-idea --');
        await zsh.waitFor(/--force\s+--purge/);
    }, 20_000);
});
