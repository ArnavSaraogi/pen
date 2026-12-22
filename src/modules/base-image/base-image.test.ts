import { describe, expect, it } from 'vitest';
import { checkMachine } from './base-image.js';

describe('the machine check', () => {
    const machine = { platform: 'linux', arch: 'x64', userId: 1000 };

    it("accepts Linux on x86_64 with the user ID of the pen's user", () => {
        expect(() => {
            checkMachine(machine);
        }).not.toThrow();
    });

    it('refuses other machines and other users', () => {
        expect(() => {
            checkMachine({ ...machine, arch: 'arm64' });
        }).toThrow('arm64');
        expect(() => {
            checkMachine({ ...machine, platform: 'darwin' });
        }).toThrow('darwin');
        expect(() => {
            checkMachine({ ...machine, userId: 1001 });
        }).toThrow('1001');
    });
});
