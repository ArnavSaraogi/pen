import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readSecrets } from '../../src/modules/secrets/index.js';
import { logFile } from '../../src/platform/paths/index.js';
import { PEN, clonePlayground, runPen, runScript, startPen, useTestPens } from './helpers/index.js';

const pens = useTestPens();

const DEPLOY_KEY = '-----BEGIN KEY-----\nline "one" $HOME\nline two\n-----END KEY-----';

describe('pen secrets', () => {
    it('gives pens a value from a file, with its lines intact', async () => {
        const saved = spawnSync('node', [PEN, 'secrets', 'set', 'DEPLOY_KEY'], { input: `${DEPLOY_KEY}\n` });
        expect(saved.status).toBe(0);
        const record = await clonePlayground({ name: pens.nameFor('secrets'), branch: 'main' });
        const pen = await startPen({ record });
        expect(await runScript({ pen, script: 'printenv DEPLOY_KEY' })).toBe(DEPLOY_KEY);
    }, 600_000);

    it('asks for a value without showing it', async () => {
        const terminal = pens.openPen('secrets', 'set', 'TYPED_KEY');
        await terminal.waitFor('Value of TYPED_KEY');
        terminal.typeLine('typed-value-654');
        expect(await terminal.waitFor('PEN_EXIT=0')).not.toContain('typed-value-654');
        expect(readSecrets().TYPED_KEY).toBe('typed-value-654');
    });

    it('lists the names, and deletes a secret', () => {
        expect(runPen('secrets', 'ls').stdout).toBe('DEPLOY_KEY\nTYPED_KEY\n');
        expect(runPen('secrets', 'rm', 'TYPED_KEY').status).toBe(0);
        expect(runPen('secrets', 'ls').stdout).toBe('DEPLOY_KEY\n');
    });

    it("keeps a value typed after the name out of pen's log", () => {
        expect(runPen('secrets', 'set', 'OTHER_KEY=inline-value-987').status).toBe(2);
        expect(runPen('secrets', 'set', 'OTHER_KEY', 'inline-value-987').status).toBe(2);
        expect(readFileSync(logFile(), 'utf8')).not.toContain('inline-value-987');
    });
});
