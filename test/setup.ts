import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Every test file gets its own XDG folders, so tests never touch the real
// ~/.config/pen, ~/.local/share/pen or ~/.local/state/pen.
const root = mkdtempSync(join(tmpdir(), 'pen-test-'));
process.env.XDG_CONFIG_HOME = join(root, 'config');
process.env.XDG_DATA_HOME = join(root, 'data');
process.env.XDG_STATE_HOME = join(root, 'state');
