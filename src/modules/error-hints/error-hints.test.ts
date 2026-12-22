import { describe, expect, it } from 'vitest';
import * as claude from '../../integrations/claude/index.js';
import * as github from '../../integrations/github/index.js';
import { PenError, UsageError } from '../../platform/errors/index.js';
import { ProgramMissingError } from '../../platform/run-program/index.js';
import { findErrorHint } from './error-hints.js';

describe('hints for errors', () => {
    it("name pen's commands for errors that don't know them", () => {
        expect(findErrorHint(new github.TokenRefusedError())).toContain('fine-grained token');
        expect(findErrorHint(new claude.TokenRefusedError())).toContain('claude setup-token');
        expect(findErrorHint(new ProgramMissingError('docker'))).toContain('pen doctor');
        expect(findErrorHint(new UsageError({ message: 'no' }))).toContain('pen --help');
    });

    it("keep the error's own hint", () => {
        expect(findErrorHint(new UsageError({ message: 'no', hint: 'its own' }))).toBe('its own');
    });

    it('are left out when there is nothing to add', () => {
        expect(findErrorHint(new PenError({ message: 'no' }))).toBeUndefined();
    });
});
