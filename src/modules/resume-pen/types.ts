import type { PreparePenProgress } from '../prepare-pen/index.js';

export interface ResumePenParams {
    readonly name: string;
    readonly onProgress: (progress: PreparePenProgress) => void;
}
