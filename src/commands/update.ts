import * as claude from '../agents/claude.js';
import { GITHUB_TOKEN, readSecrets } from '../config.js';
import { update } from '../tools.js';
import type { Command } from './index.js';

export const updateCommand: Command = {
  name: 'update',
  usage: 'update',
  summary: `Update the ${claude.PRODUCT} and gh that pens use`,
  details: [
    'Pens pick up the new versions the next time Claude starts. This also happens on',
    'its own, at most once a day, when pen starts Claude.',
  ],
  positionals: { min: 0, max: 0 },
  async run() {
    const results = await update(readSecrets()[GITHUB_TOKEN]);
    for (const { tool, from, to } of results) {
      process.stdout.write(from === to ? `${tool} ${to} (already the newest)\n` : `${tool} ${from ?? '(none)'} -> ${to}\n`);
    }
  },
};
