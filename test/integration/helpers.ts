import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { readSecrets, type Secrets } from '../../src/config.js';
import { secretsFile } from '../../src/paths.js';

/** The test repo. Override with PEN_PLAYGROUND=owner/repo. */
export const PLAYGROUND = process.env.PEN_PLAYGROUND ?? 'ArnavSaraogi/pen-playground';

/**
 * Points this test file's config folder at the real secrets.json with a
 * symlink, so the tokens stay in that one file.
 */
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
