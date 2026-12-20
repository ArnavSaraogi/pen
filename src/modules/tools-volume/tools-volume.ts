import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import * as github from '../../integrations/github/index.js';
import { isDailyJobDue, markDailyJobDone } from '../../platform/daily-jobs/index.js';
import { PenError } from '../../platform/errors/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { HELPER_SCRIPT, HELPER_VERSION } from './helper-script.js';
import {
    ToolsVolumeStep,
    Tool,
    type InstallMissingToolsParams,
    type ToolUpdate,
    type ToolVersion,
    type ToolVersions,
    type UpdateToolsOnceADayParams,
    type UpdateToolsParams,
} from './types.js';

export const TOOLS_FOLDER = '/opt/pen';
export const TOOLS_BIN_FOLDER = `${TOOLS_FOLDER}/bin`;
export const HELPER_PATH = `${TOOLS_BIN_FOLDER}/pen-helper`;

export const TOOL_NAMES: Readonly<Record<Tool, string>> = { [Tool.ClaudeCode]: claude.PRODUCT_NAME, [Tool.Gh]: 'gh' };

export const TOOLS_LABEL = 'pen.tools';
const TOOLS_LABELS: docker.Labels = { [TOOLS_LABEL]: 'true' };

export const TOOLS_UPDATE_JOB = 'tools-checked';

const RELEASE_VERSION = /^\d+\.\d+\.\d+$/;
const GH_REPO = 'cli/cli';

/** Tests use their own volume, through PEN_TOOLS_VOLUME. */
export function toolsVolumeName(): string {
    const fromTests = process.env.PEN_TOOLS_VOLUME;
    return fromTests === undefined || fromTests === '' ? 'pen-tools' : fromTests;
}

function runWithToolsVolume({ script, input }: { script: string; input?: string }): Promise<string> {
    return docker.runHelperContainer({
        labels: TOOLS_LABELS,
        mounts: [{ kind: docker.MountKind.Volume, source: toolsVolumeName(), target: TOOLS_FOLDER }],
        script,
        ...(input === undefined ? {} : { input }),
    });
}

async function createToolsVolume(): Promise<void> {
    const name = toolsVolumeName();
    const labels = await docker.findVolumeLabels(name);
    if (labels === undefined) {
        await docker.createVolume({ name, labels: TOOLS_LABELS });
        return;
    }
    if (!(TOOLS_LABEL in labels)) {
        throw new PenError({
            message: `there's already a Docker volume called ${name} that pen didn't make, so pen won't touch it.`,
            hint: `If you don't need it, delete it with \`docker volume rm ${name}\`, then try again.`,
        });
    }
}

export async function readToolVersions(): Promise<ToolVersions | undefined> {
    const labels = await docker.findVolumeLabels(toolsVolumeName());
    if (labels === undefined || !(TOOLS_LABEL in labels)) return undefined;
    const output = await runWithToolsVolume({
        script: `
for tool in ${claude.PROGRAM} gh; do
  target=$(readlink ${TOOLS_BIN_FOLDER}/$tool 2>/dev/null || true)
  echo "$tool \${target##*/}"
done
echo "helper $(sed -n 's/^# pen-helper version //p' ${HELPER_PATH} 2>/dev/null || true)"
`,
    });
    const found = new Map(
        output
            .trim()
            .split('\n')
            .map((line) => {
                const [key = '', value = ''] = line.split(' ');
                return [key, value === '' ? undefined : value] as const;
            }),
    );
    const helper = found.get('helper');
    return {
        claudeCode: found.get(claude.PROGRAM),
        gh: found.get('gh'),
        helper: helper === undefined ? undefined : Number(helper),
    };
}

function ghArchitecture(): string {
    if (process.arch === 'x64') return 'amd64';
    if (process.arch === 'arm64') return 'arm64';
    throw new PenError({
        message: `pen doesn't support ${process.arch} machines.`,
        hint: 'pen runs on Linux, on x86_64 or arm64.',
    });
}

function formatGhInstallScript(version: string): string {
    const name = `gh_${version}_linux_${ghArchitecture()}`;
    const base = `https://github.com/cli/cli/releases/download/v${version}`;
    return `
tmp=$(mktemp -d)
curl -fsSL -o "$tmp/${name}.tar.gz" "${base}/${name}.tar.gz"
curl -fsSL -o "$tmp/checksums.txt" "${base}/gh_${version}_checksums.txt"
(cd "$tmp" && grep " ${name}.tar.gz$" checksums.txt | sha256sum -c --quiet -)
tar -xzf "$tmp/${name}.tar.gz" -C "$tmp"
mkdir -p ${TOOLS_FOLDER}/gh
cp "$tmp/${name}/bin/gh" ${TOOLS_FOLDER}/gh/.${version}.new
mv -Tf ${TOOLS_FOLDER}/gh/.${version}.new ${TOOLS_FOLDER}/gh/${version}
rm -rf "$tmp"
link ../gh/${version} gh
keep_two ${TOOLS_FOLDER}/gh
`;
}

function formatToolInstallScript({ tool, version }: ToolVersion): string {
    switch (tool) {
        case Tool.ClaudeCode:
            return `installed=$(${claude.formatInstallScript({ toolsFolder: TOOLS_FOLDER, version })})
link "../claude/$installed" ${claude.PROGRAM}
keep_two ${TOOLS_FOLDER}/claude`;
        case Tool.Gh:
            return formatGhInstallScript(version);
        default:
            return assertNever(tool);
    }
}

async function installTools(tools: readonly ToolVersion[]): Promise<void> {
    for (const { version } of tools) {
        if (!RELEASE_VERSION.test(version)) {
            throw new PenError({
                message: `refusing to install odd version "${version}".`,
                hint: 'Pens keep the current tools. Run `pen update` again later.',
            });
        }
    }
    const script = [
        `exec 9>${TOOLS_FOLDER}/.lock`,
        'flock 9',
        `mkdir -p ${TOOLS_BIN_FOLDER}`,
        `link() { ln -sfn "$1" "${TOOLS_BIN_FOLDER}/.$2.new" && mv -Tf "${TOOLS_BIN_FOLDER}/.$2.new" "${TOOLS_BIN_FOLDER}/$2"; }`,
        'keep_two() { ls -1t "$1" | tail -n +3 | while read -r old; do rm -rf -- "$1/$old"; done; }',
        ...tools.map(formatToolInstallScript),
        `cat > ${HELPER_PATH}.new && chmod 755 ${HELPER_PATH}.new && mv -Tf ${HELPER_PATH}.new ${HELPER_PATH}`,
    ].join('\n');
    await runWithToolsVolume({ script, input: HELPER_SCRIPT });
}

export async function updateTools({ githubToken, onProgress }: UpdateToolsParams): Promise<readonly ToolUpdate[]> {
    await createToolsVolume();
    const [current, claudeLatest, ghLatest] = await Promise.all([
        readToolVersions(),
        claude.readLatestVersion(),
        github.readLatestRelease({ token: githubToken, repo: GH_REPO }),
    ]);
    const updates: readonly ToolUpdate[] = [
        { tool: Tool.ClaudeCode, from: current?.claudeCode, to: claudeLatest },
        { tool: Tool.Gh, from: current?.gh, to: ghLatest.replace(/^v/, '') },
    ];
    const changed = updates.filter((update) => update.from !== update.to);
    if (changed.length > 0 || current?.helper !== HELPER_VERSION) {
        const tools = changed.map(({ tool, to }) => ({ tool, version: to }));
        if (tools.length > 0) onProgress({ step: ToolsVolumeStep.Installing, tools });
        await installTools(tools);
        if (changed.length > 0) {
            writeLogEntry(
                `updated tools: ${changed.map(({ tool, from, to }) => `${TOOL_NAMES[tool]} ${from ?? '(none)'} -> ${to}`).join(', ')}`,
            );
        }
    }
    markDailyJobDone(TOOLS_UPDATE_JOB);
    return updates;
}

export async function installMissingTools({ githubToken, onProgress }: InstallMissingToolsParams): Promise<void> {
    const current = await readToolVersions();
    if (current?.claudeCode === undefined || current.gh === undefined || current.helper === undefined) {
        await updateTools({ githubToken, onProgress });
        return;
    }
    if (current.helper !== HELPER_VERSION) await installTools([]);
}

export async function updateToolsOnceADay({ githubToken, onProgress }: UpdateToolsOnceADayParams): Promise<void> {
    const current = await readToolVersions();
    const isMissing = current?.claudeCode === undefined || current.gh === undefined || current.helper === undefined;
    if (isMissing) {
        await updateTools({ githubToken, onProgress });
        return;
    }
    if (isDailyJobDue(TOOLS_UPDATE_JOB)) {
        try {
            await updateTools({ githubToken, onProgress });
        } catch (error) {
            if (!(error instanceof PenError)) throw error;
            onProgress({ step: ToolsVolumeStep.UpdateFailed, problem: error.message });
        }
        return;
    }
    if (current.helper !== HELPER_VERSION) await installTools([]);
}
