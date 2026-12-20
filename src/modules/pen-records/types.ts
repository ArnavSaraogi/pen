export interface PenRecord {
    /** Bump it when the format changes in a way older versions of pen can't read. */
    readonly version: number;
    readonly name: string;
    readonly repo: string;
    readonly startBranch: string;
    readonly image?: string;
    readonly created: string;
    readonly lastUsed: string;
    readonly removedBranch?: string;
}

export interface PenPaths {
    readonly penFolder: string;
    readonly recordFile: string;
    readonly claudeFolder: string;
    readonly cloneParentFolder: string;
    readonly buildLogFile: string;
    readonly generatedConfigFolder: string;
}

export interface CreatePenRecordParams {
    readonly name: string;
    readonly repo: string;
    readonly startBranch: string;
}

export interface UnreadableRecord {
    readonly name: string;
    readonly problem: string;
}

export interface ListPenRecordsResult {
    readonly records: readonly PenRecord[];
    readonly unreadable: readonly UnreadableRecord[];
}
