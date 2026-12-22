export {
    cloneRepository,
    countChangedFiles,
    countDetachedHeadCommits,
    countUnpushedCommits,
    credentialEnvironment,
    findCurrentBranch,
    findHostIdentity,
    findVersion,
    listLocalBranches,
    listWorktreeLinks,
} from './git.js';
export type {
    CloneRepositoryParams,
    CountChangedFilesParams,
    CountDetachedHeadCommitsParams,
    CountUnpushedCommitsParams,
    CredentialEnvironmentParams,
    Identity,
    RunHostGitParams,
    Setting,
    WorktreeLink,
} from './types.js';
