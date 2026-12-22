import * as docker from '../../integrations/docker/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import {
    BaseImageStep,
    type DownloadBaseImageIfMissingParams,
    type Machine,
    type UpdateBaseImageParams,
    type UpdateBaseImageResult,
} from './types.js';

/** Microsoft publishes it for x86_64 only. */
export const BASE_IMAGE = 'mcr.microsoft.com/devcontainers/universal:6';

/** Docker forgets the name of an image when a newer one takes it. */
export const OLD_IMAGES = 'pen-old-base-image';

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

export async function hasBaseImage(): Promise<boolean> {
    return (await docker.findImageId(BASE_IMAGE)) !== undefined;
}

export async function downloadBaseImageIfMissing({ onProgress }: DownloadBaseImageIfMissingParams): Promise<void> {
    if (await hasBaseImage()) return;
    onProgress({ step: BaseImageStep.Downloading });
    await docker.pullImage(BASE_IMAGE);
}

/** The ones a container still uses stay until a later update. */
export async function deleteUnusedOldImages(): Promise<void> {
    for (const name of await docker.listImageNames(OLD_IMAGES)) {
        if (await docker.deleteImageIfUnused(name)) writeLogEntry(`deleted the old base image ${name}`);
    }
}

export async function updateBaseImage({ onProgress }: UpdateBaseImageParams): Promise<UpdateBaseImageResult> {
    const before = await docker.findImageId(BASE_IMAGE);
    onProgress({ step: before === undefined ? BaseImageStep.Downloading : BaseImageStep.LookingForUpdate });
    await docker.pullImage(BASE_IMAGE);
    const isChanged = before !== (await docker.findImageId(BASE_IMAGE));
    if (isChanged) writeLogEntry('updated the base image');
    if (isChanged && before !== undefined) {
        const shortId = before.replace('sha256:', '').slice(0, 12);
        await docker.nameImage({ image: before, name: `${OLD_IMAGES}:${shortId}` });
    }
    await deleteUnusedOldImages();
    return { isChanged };
}
