import { describe, expect, it } from 'vitest';
import { describeWorkAtRisk } from './remove-pen.js';

describe("pen rm's account of unsaved work", () => {
    it.each([
        [{ changedFiles: 0, unpushed: [] }, undefined],
        [{ changedFiles: 1, unpushed: [] }, '1 changed file'],
        [
            { changedFiles: 0, unpushed: [{ branch: 'fix', commits: 1 }] },
            "commits that aren't on GitHub on fix (1 commit)",
        ],
        [
            {
                changedFiles: 3,
                unpushed: [
                    { branch: 'fix', commits: 2 },
                    { branch: 'detached HEAD', commits: 1 },
                ],
            },
            "3 changed files, and commits that aren't on GitHub on fix (2 commits), detached HEAD (1 commit)",
        ],
    ])('%j: %s', (work, words) => {
        expect(describeWorkAtRisk(work)).toBe(words);
    });
});
