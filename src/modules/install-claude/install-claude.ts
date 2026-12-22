import { existsSync, mkdirSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import { isDailyJobDue, markDailyJobDone } from '../../platform/daily-jobs/index.js';
import { PenError } from '../../platform/errors/index.js';
import { runWithLock } from '../../platform/lock/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { dataFolder } from '../../platform/paths/index.js';
import { BASE_IMAGE, PEN_USER, downloadBaseImageIfMissing } from '../base-image/index.js';
import { PenLabel } from '../pen-containers/index.js';
import {
    InstallClaudeStep,
    type UpdateClaudeOnceADayParams,
    type UpdateClaudeParams,
    type UpdateClaudeResult,
} from './types.js';

export const CLAUDE_UPDATE_JOB = 'claude-update-checked';

const INSTALL_WAIT_MS = 5 * 60 * 1000;

const VERSIONS = 'versions';
const PROGRAMS = 'bin';
const FOLDER_IN_PEN = '/opt/pen';
export const PROGRAMS_FOLDER_IN_PEN = `${FOLDER_IN_PEN}/${PROGRAMS}`;

/** Holds versions/<version>, and bin/claude: a link to the version pens use. */
export function installFolder(): string {
    return join(dataFolder(), 'claude-code');
}

function programLink(): string {
    return join(installFolder(), PROGRAMS, claude.PROGRAM);
}

export function claudeMount(): docker.Mount {
    return { source: installFolder(), target: FOLDER_IN_PEN, isReadOnly: true };
}

export function findInstalledClaudeVersion(): string | undefined {
    const link = programLink();
    return existsSync(link) ? basename(readlinkSync(link)) : undefined;
}

/** Renaming a new link over the old one leaves no moment without a link. */
function linkVersion(version: string): void {
    const link = programLink();
    const newLink = `${link}.new`;
    rmSync(newLink, { force: true });
    symlinkSync(join('..', VERSIONS, version), newLink);
    renameSync(newLink, link);
}

function deleteOtherVersions(keptVersions: readonly (string | undefined)[]): void {
    const folder = join(installFolder(), VERSIONS);
    for (const version of readdirSync(folder)) {
        if (!keptVersions.includes(version)) rmSync(join(folder, version), { recursive: true });
    }
}

async function installVersion(version: string): Promise<void> {
    for (const folder of [VERSIONS, PROGRAMS]) mkdirSync(join(installFolder(), folder), { recursive: true });
    await docker.runHelperContainer({
        image: BASE_IMAGE,
        user: PEN_USER.name,
        labels: { [PenLabel.Helper]: claude.PROGRAM },
        mounts: [{ ...claudeMount(), isReadOnly: false }],
        script: claude.formatInstallScript({ version, file: `${FOLDER_IN_PEN}/${VERSIONS}/${version}` }),
    });
    linkVersion(version);
}

async function installNewestVersion({ onProgress }: UpdateClaudeParams): Promise<UpdateClaudeResult> {
    const from = findInstalledClaudeVersion();
    const to = await claude.readLatestVersion();
    if (from !== to) {
        await downloadBaseImageIfMissing({ onProgress });
        onProgress({ step: InstallClaudeStep.Installing, version: to });
        await installVersion(to);
        // A Claude that is open now still runs the version from before.
        deleteOtherVersions([from, to]);
        writeLogEntry(`updated ${claude.PRODUCT_NAME} ${from ?? '(none)'} -> ${to}`);
    }
    markDailyJobDone(CLAUDE_UPDATE_JOB);
    return { from, to };
}

export function updateClaude(params: UpdateClaudeParams): Promise<UpdateClaudeResult> {
    return runWithLock({
        name: installFolder(),
        waitMs: INSTALL_WAIT_MS,
        createBusyError: () =>
            new PenError({
                message: `another pen command is still installing ${claude.PRODUCT_NAME}.`,
                hint: 'Wait for it to finish, then try again.',
            }),
        run: () => installNewestVersion(params),
    });
}

/** Installs Claude Code when it's missing. When a daily update fails, pens keep the version they have. */
export async function updateClaudeOnceADay({ onProgress }: UpdateClaudeOnceADayParams): Promise<void> {
    const isMissing = findInstalledClaudeVersion() === undefined;
    if (!isMissing && !isDailyJobDue(CLAUDE_UPDATE_JOB)) return;
    try {
        await updateClaude({ onProgress });
    } catch (error) {
        if (isMissing || !(error instanceof PenError)) throw error;
        onProgress({ step: InstallClaudeStep.UpdateFailed, problem: error.message });
    }
}
