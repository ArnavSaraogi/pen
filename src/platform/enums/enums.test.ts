import { describe, expect, it } from 'vitest';
import { findEnumMember } from './enums.js';

enum Pet {
    Dog = 'dog',
    Cat = 'cat',
}

describe('findEnumMember', () => {
    it("finds a member by its value, and nothing for a value that isn't one", () => {
        expect(findEnumMember({ enumObject: Pet, value: 'cat' })).toBe(Pet.Cat);
        expect(findEnumMember({ enumObject: Pet, value: 'Cat' })).toBeUndefined();
    });
});
