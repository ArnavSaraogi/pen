import * as git from '../../integrations/git/index.js';
import * as github from '../../integrations/github/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { readConfig } from '../config/index.js';
import { PenDataPart, deletePenData } from '../delete-pen-data/index.js';
import { checkPenName, cloneFolder, createPenRecord, isPenNameTaken, penPaths } from '../pen-records/index.js';
import { updateToolsOnceADay } from '../tools-volume/index.js';
import { checkPenRunningLimit } from '../check-pen-running-limit/index.js';
import { readClaudeToken, readGitHubToken, readSecrets } from '../secrets/index.js';
import { startPenContainer } from '../start-pen-container/index.js';
import { CreatePenOutcome, CreatePenStep, type CreatePenParams, type CreatePenResult } from './types.js';

/** Where the devcontainer CLI looks for a repo config. */
const CONFIG_FILES = ['.devcontainer/devcontainer.json', '.devcontainer.json'];

class InterruptedError extends Error {}

const FAILED_CREATE_PARTS = [
    PenDataPart.DockerObjects,
    PenDataPart.GeneratedConfig,
    PenDataPart.Clone,
    PenDataPart.PenFolder,
];

export async function createPen({
    repo,
    name,
    fromBranch,
    signal,
    onProgress,
}: CreatePenParams): Promise<CreatePenResult> {
    checkPenName(name);
    if (isPenNameTaken(name)) {
        throw new PenError({
            message: `the name ${name} is already used on this machine.`,
            hint: `Pick another name, or run \`pen ls --all\` to see the pens here (\`pen rm ${name} --purge\` frees a name).`,
        });
    }
    const secrets = readSecrets();
    const token = readGitHubToken(secrets);
    readClaudeToken(secrets);
    const config = readConfig();
    const repository = await github.readRepository({ token, repo });
    const branch = fromBranch ?? repository.defaultBranch;
    if (
        fromBranch !== undefined &&
        !(await github.hasBranch({ token, repo: repository.fullName, branch: fromBranch }))
    ) {
        throw new PenError({
            message: `${repository.fullName} has no branch ${fromBranch} on GitHub.`,
            hint: 'Check the branch name, or leave out --from to start from the default branch.',
        });
    }
    let hasConfig = false;
    for (const path of CONFIG_FILES) {
        if (await github.hasFile({ token, repo: repository.fullName, branch, path })) {
            hasConfig = true;
            break;
        }
    }
    if (!hasConfig) {
        throw new PenError({
            message: `${repository.fullName} has no devcontainer config on ${branch}.`,
            hint: "pen needs .devcontainer/devcontainer.json or .devcontainer.json in the repo; see the examples in pen's README.",
        });
    }
    await checkPenRunningLimit({ config, name });

    const record = createPenRecord({ name, repo: repository.fullName, startBranch: branch });
    const stopIfInterrupted = (): void => {
        if (signal.aborted) throw new InterruptedError();
    };
    try {
        onProgress({ step: CreatePenStep.Cloning, repo: repository.fullName, branch });
        await git.cloneRepository({ token, repo: repository.fullName, branch, folder: cloneFolder(record) });
        stopIfInterrupted();
        await updateToolsOnceADay({ githubToken: token, onProgress });
        stopIfInterrupted();
        const started = await startPenContainer({ record, config, secrets, onProgress });
        stopIfInterrupted();
        writeLogEntry(`created pen ${name} from ${repository.fullName} (${branch})`);
        return { outcome: CreatePenOutcome.Created, started };
    } catch (error) {
        if (signal.aborted) {
            writeLogEntry(`pen new for ${name} was interrupted`);
            return { outcome: CreatePenOutcome.Interrupted };
        }
        let cleanupProblem = '';
        try {
            await deletePenData({ name, parts: FAILED_CREATE_PARTS });
        } catch (cleanupError) {
            const reason = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
            cleanupProblem = ` Cleaning up failed too (${reason}): delete what's left with \`pen rm ${name} --force --purge\`.`;
        }
        const reason = error instanceof Error ? error.message : String(error);
        writeLogEntry(`pen new for ${name} failed, deleted what it made: ${reason}`);
        if (error instanceof PenError) {
            const { buildLogFile } = penPaths(name);
            const hint = error.hint?.includes(buildLogFile)
                ? error.hint
                : [error.hint, `The build log is ${buildLogFile}`].filter((line) => line !== undefined).join('\n');
            throw new PenError({ message: error.message, hint: hint + cleanupProblem });
        }
        throw error;
    }
}
