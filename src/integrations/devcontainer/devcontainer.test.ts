import { describe, expect, it } from 'vitest';
import { determineCliImageName } from './devcontainer.js';

describe("the devcontainer CLI's image names", () => {
    it('match what the CLI builds for a workspace folder', () => {
        // Seen from devcontainer CLI 0.93.0 for this folder.
        expect(determineCliImageName('/tmp/claude-1000/s/587446299014/scratchpad/item4/main-clone')).toBe(
            'vsc-main-clone-dce752924610aa4e17f66dfb62b007b7502dae6a5a32966bcf227dbdf514682d',
        );
        expect(determineCliImageName('/x/My_Repo.v2')).toMatch(/^vsc-my_repo\.v2-[0-9a-f]{64}$/);
    });
});
