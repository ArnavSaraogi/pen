import { doctorCommand } from './doctor.js';
import { setupCommand } from './setup.js';
import type { Command } from './types.js';

export const COMMANDS: readonly Command[] = [setupCommand, doctorCommand];
