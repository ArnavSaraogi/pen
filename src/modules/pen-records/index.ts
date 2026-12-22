export {
    PEN_NAME_MAX_LENGTH,
    PEN_RECORD_VERSION,
    checkPenName,
    cloneFolder,
    createPenRecord,
    findPenNameProblem,
    findPenRecord,
    hasClone,
    isPenNameTaken,
    listPenRecords,
    markPenUsed,
    penPaths,
    readPenRecord,
    repoName,
    workspaceFolder,
    writePenRecord,
} from './pen-records.js';
export type { CreatePenRecordParams, ListPenRecordsResult, PenPaths, PenRecord, UnreadableRecord } from './types.js';
