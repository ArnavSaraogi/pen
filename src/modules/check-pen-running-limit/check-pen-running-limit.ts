import { PenError } from '../../platform/errors/index.js';
import { listRunningPenNames } from '../pen-docker-objects/index.js';
import type { CheckPenRunningLimitParams } from './types.js';

export async function checkPenRunningLimit({ config, name }: CheckPenRunningLimitParams): Promise<void> {
    if (config.maxRunning === undefined) return;
    const running = (await listRunningPenNames()).filter((runningName) => runningName !== name);
    if (running.length >= config.maxRunning) {
        throw new PenError({
            message: `${running.length} pen${running.length === 1 ? ' is' : 's are'} running, the most maxRunning in config.json allows.`,
            hint: `Stop one with \`pen stop <name>\` (running: ${running.join(', ')}), or raise maxRunning.`,
        });
    }
}
