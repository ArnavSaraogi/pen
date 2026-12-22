import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PenError, UsageError } from '../../platform/errors/index.js';
import { findJsonFile, isJsonObject, writeFileAtomically } from '../../platform/json-file/index.js';
import { pensFolder, startLogsFolder } from '../../platform/paths/index.js';
import type {
    CreatePenRecordParams,
    ListPenRecordsResult,
    PenPaths,
    PenRecord,
    UnreadableRecord,
    UpdatePenRecordParams,
} from './types.js';

export const PEN_RECORD_VERSION = 1;
export const PEN_NAME_MAX_LENGTH = 40;
const PEN_NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

export function findPenNameProblem(name: string): string | undefined {
    if (!PEN_NAME_PATTERN.test(name)) {
        return `"${name}" isn't a valid pen name: use lowercase letters, digits and dashes, starting with a letter.`;
    }
    if (name.length > PEN_NAME_MAX_LENGTH) {
        return `"${name}" is too long for a pen name: use at most ${PEN_NAME_MAX_LENGTH} characters.`;
    }
    return undefined;
}

export function checkPenName(name: string): void {
    const problem = findPenNameProblem(name);
    if (problem !== undefined) throw new UsageError({ message: problem, hint: 'For example: fix-login, add-tests-2.' });
}

export function penPaths(name: string): PenPaths {
    const penFolder = join(pensFolder(), name);
    return {
        penFolder,
        recordFile: join(penFolder, 'pen.json'),
        claudeFolder: join(penFolder, 'claude'),
        cloneParentFolder: join(penFolder, 'clone'),
        startLogFile: join(startLogsFolder(), `${name}.log`),
    };
}

export function repoName(repo: string): string {
    return repo.slice(repo.indexOf('/') + 1);
}

export function cloneFolder(record: Pick<PenRecord, 'name' | 'repo'>): string {
    return join(penPaths(record.name).cloneParentFolder, repoName(record.repo));
}

/** Where the clone is inside the pen's container. */
export function workspaceFolder(record: Pick<PenRecord, 'repo'>): string {
    return `/workspaces/${repoName(record.repo)}`;
}

export function hasClone(record: Pick<PenRecord, 'name' | 'repo'>): boolean {
    return existsSync(join(cloneFolder(record), '.git'));
}

function fixRecordHint(name: string): string {
    return `Fix it by hand, or delete the pen with \`pen rm ${name} --purge\`.`;
}

function parsePenRecord({ name, raw }: { name: string; raw: unknown }): PenRecord {
    const file = penPaths(name).recordFile;
    if (!isJsonObject(raw) || typeof raw.version !== 'number') {
        throw new PenError({
            message: `${file} isn't a pen record.`,
            hint: `Delete the pen with \`pen rm ${name} --purge\`.`,
        });
    }
    if (raw.version > PEN_RECORD_VERSION) {
        throw new PenError({
            message: `pen ${name} was made by a newer version of pen (record format ${raw.version}).`,
            hint: 'Update pen: `git pull && npm install && npm run build` in its folder.',
        });
    }
    const readField = (field: string): string => {
        const value = raw[field];
        if (typeof value !== 'string') {
            throw new PenError({ message: `${file} is missing "${field}".`, hint: fixRecordHint(name) });
        }
        return value;
    };
    return {
        version: raw.version,
        name: readField('name'),
        repo: readField('repo'),
        startBranch: readField('startBranch'),
        isSetUp: raw.isSetUp === true,
        created: readField('created'),
        lastUsed: readField('lastUsed'),
        removedBranch: typeof raw.removedBranch === 'string' ? raw.removedBranch : undefined,
    };
}

export function findPenRecord(name: string): PenRecord | undefined {
    const raw = findJsonFile({ file: penPaths(name).recordFile, fixHint: fixRecordHint(name) });
    return raw === undefined ? undefined : parsePenRecord({ name, raw });
}

export function readPenRecord(name: string): PenRecord {
    checkPenName(name);
    const record = findPenRecord(name);
    if (record === undefined) {
        throw new PenError({
            message: `there's no pen called ${name} on this machine.`,
            hint: 'Run `pen ls --all` to see the pens here, or `pen new <repo> <name>` to make one.',
        });
    }
    return record;
}

function writePenRecord(record: PenRecord): void {
    const file = penPaths(record.name).recordFile;
    writeFileAtomically({ file, text: `${JSON.stringify(record, null, 2)}\n`, mode: 0o644 });
}

/** Reads the record again first: another command may have changed the rest of it, or purged the pen. */
export function updatePenRecord({ name, changes }: UpdatePenRecordParams): void {
    const record = findPenRecord(name);
    if (record !== undefined) writePenRecord({ ...record, ...changes });
}

export function markPenUsed(name: string): void {
    updatePenRecord({ name, changes: { lastUsed: new Date().toISOString() } });
}

export function listPenRecords(): ListPenRecordsResult {
    let names: string[];
    try {
        names = readdirSync(pensFolder()).sort();
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { records: [], unreadable: [] };
        throw error;
    }
    const records: PenRecord[] = [];
    const unreadable: UnreadableRecord[] = [];
    for (const name of names) {
        if (findPenNameProblem(name) !== undefined) continue;
        try {
            const record = findPenRecord(name);
            if (record) records.push(record);
        } catch (error) {
            if (!(error instanceof PenError)) throw error;
            unreadable.push({ name, problem: error.message });
        }
    }
    return { records, unreadable };
}

export function isPenNameTaken(name: string): boolean {
    return existsSync(penPaths(name).penFolder);
}

export function createPenRecord({ name, repo, startBranch }: CreatePenRecordParams): PenRecord {
    const paths = penPaths(name);
    mkdirSync(pensFolder(), { recursive: true });
    try {
        mkdirSync(paths.penFolder);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
            throw new PenError({
                message: `the name ${name} is already used on this machine.`,
                hint: `Pick another name, or run \`pen ls --all\` to see the pens here (\`pen rm ${name} --purge\` frees a name).`,
            });
        }
        throw error;
    }
    mkdirSync(paths.claudeFolder);
    mkdirSync(paths.cloneParentFolder);
    const now = new Date().toISOString();
    const record: PenRecord = {
        version: PEN_RECORD_VERSION,
        name,
        repo,
        startBranch,
        isSetUp: false,
        created: now,
        lastUsed: now,
    };
    writePenRecord(record);
    return record;
}
