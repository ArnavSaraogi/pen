import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { readSecrets, type Secrets } from '../../src/modules/secrets/index.js';
import { secretsFile } from '../../src/platform/paths/index.js';

export const PLAYGROUND = process.env.PEN_PLAYGROUND ?? 'ArnavSaraogi/pen-playground';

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
