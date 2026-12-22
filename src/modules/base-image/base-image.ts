import { PenError } from '../../platform/errors/index.js';
import type { Machine } from './types.js';

/** Microsoft publishes it for x86_64 only. */
export const BASE_IMAGE = 'mcr.microsoft.com/devcontainers/universal:6';

/** The image starts as root by default, and Claude refuses to skip permission prompts as root. */
export const PEN_USER = { name: 'codespace', id: 1000, home: '/home/codespace' } as const;

function readThisMachine(): Machine {
    return { platform: process.platform, arch: process.arch, userId: process.getuid?.() };
}

export function checkMachine({ platform, arch, userId }: Machine = readThisMachine()): void {
    if (platform !== 'linux' || arch !== 'x64') {
        throw new PenError({ message: `${platform} ${arch} isn't supported.`, hint: 'pen runs on Linux, on x86_64.' });
    }
    if (userId !== PEN_USER.id) {
        throw new PenError({
            message: `pen needs your user ID to be ${PEN_USER.id}, and it's ${userId ?? 'unknown'}.`,
            hint: `Claude has user ID ${PEN_USER.id} in a pen, and can't edit another user's files. Run pen as the user with that ID.`,
        });
    }
}
