export interface PenRecord {
    /** Bump it when the format changes in a way older versions of pen can't read. */
    readonly version: number;
    readonly name: string;
    readonly repo: string;
    readonly startBranch: string;
    /** Whether the container was made and the dotfiles installed. */
    readonly isSetUp: boolean;
    readonly created: string;
    readonly lastUsed: string;
    /** The branch the clone was on when `pen rm` deleted it. */
    readonly removedBranch?: string | undefined;
}

export interface UpdatePenRecordParams {
    readonly name: string;
    readonly changes: Partial<Pick<PenRecord, 'isSetUp' | 'lastUsed' | 'removedBranch'>>;
}

export interface PenPaths {
    readonly penFolder: string;
    readonly recordFile: string;
    readonly claudeFolder: string;
    readonly cloneParentFolder: string;
    readonly startLogFile: string;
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
