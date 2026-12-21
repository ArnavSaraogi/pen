import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

const configHome = process.env.XDG_CONFIG_HOME;
process.env.PEN_TEST_REAL_SECRETS ??= join(
    configHome !== undefined && configHome !== '' ? configHome : join(homedir(), '.config'),
    'pen',
    'secrets.json',
);

const root = mkdtempSync(join(tmpdir(), 'pen-test-'));
process.env.XDG_CONFIG_HOME = join(root, 'config');
process.env.XDG_DATA_HOME = join(root, 'data');
process.env.XDG_STATE_HOME = join(root, 'state');
process.env.TMPDIR = join(root, 'tmp');
mkdirSync(process.env.TMPDIR);

afterAll(() => {
    rmSync(root, { recursive: true, force: true });
});
