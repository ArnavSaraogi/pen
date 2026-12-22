import { existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PenError, UsageError } from '../../platform/errors/index.js';
import { findJsonFile, isJsonObject } from '../../platform/json-file/index.js';
import { buildsFolder, pensFolder } from '../../platform/paths/index.js';
import type { CreatePenRecordParams, ListPenRecordsResult, PenPaths, PenRecord, UnreadableRecord } from './types.js';

export const PEN_RECORD_VERSION = 1;
export const PEN_NAME_MAX_LENGTH = 40;
const PEN_NAME_PATTERN = /^[a-z][a-z0-9-]*$/;
const REQUIRED_FIELDS = ['name', 'repo', 'startBranch', 'created', 'lastUsed'] as const;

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
        buildLogFile: join(buildsFolder(), `${name}.log`),
        generatedConfigFolder: join(buildsFolder(), name),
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

function checkRecord({ name, raw }: { name: string; raw: unknown }): PenRecord {
    const file = penPaths(name).recordFile;
    const fixHint = `Fix it by hand, or delete the pen with \`pen rm ${name} --purge\`.`;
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
    for (const field of REQUIRED_FIELDS) {
        if (typeof raw[field] !== 'string')
            throw new PenError({ message: `${file} is missing "${field}".`, hint: fixHint });
    }
    return raw as unknown as PenRecord;
}

export function findPenRecord(name: string): PenRecord | undefined {
    const raw = findJsonFile({
        file: penPaths(name).recordFile,
        fixHint: `Fix it by hand, or delete the pen with \`pen rm ${name} --purge\`.`,
    });
    return raw === undefined ? undefined : checkRecord({ name, raw });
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

export function writePenRecord(record: PenRecord): void {
    const file = penPaths(record.name).recordFile;
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`);
    renameSync(temporary, file);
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
    const record: PenRecord = { version: PEN_RECORD_VERSION, name, repo, startBranch, created: now, lastUsed: now };
    writePenRecord(record);
    return record;
}

export function markPenUsed(record: PenRecord): PenRecord {
    const used = { ...record, lastUsed: new Date().toISOString() };
    try {
        writePenRecord(used);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    return used;
}
