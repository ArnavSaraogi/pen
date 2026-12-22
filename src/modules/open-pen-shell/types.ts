import type { PreparePenProgress } from '../prepare-pen/index.js';

export interface OpenPenShellParams {
    readonly name: string;
    readonly onProgress: (progress: PreparePenProgress) => void;
}
