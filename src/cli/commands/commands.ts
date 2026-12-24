import { completionCommand } from './completion.js';
import { doctorCommand } from './doctor.js';
import { lsCommand } from './ls.js';
import { newCommand } from './new.js';
import { pruneCommand } from './prune.js';
import { resumeCommand } from './resume.js';
import { rmCommand } from './rm.js';
import { secretsCommand } from './secrets.js';
import { setupCommand } from './setup.js';
import { shellCommand } from './shell.js';
import { stopCommand } from './stop.js';
import type { Command } from './types.js';
import { updateCommand } from './update.js';

export const COMMANDS: readonly Command[] = [
    newCommand,
    resumeCommand,
    shellCommand,
    lsCommand,
    stopCommand,
    rmCommand,
    pruneCommand,
    setupCommand,
    secretsCommand,
    doctorCommand,
    updateCommand,
    completionCommand,
];
