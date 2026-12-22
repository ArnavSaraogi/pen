import { describe, expect, it } from 'vitest';
import { determinePenState } from './pen-status.js';
import { PenState } from './types.js';

describe('pen states', () => {
    it.each([
        [{ hasClone: true, isContainerRunning: true, isClaudeRunning: true }, PenState.Active],
        [{ hasClone: true, isContainerRunning: true, isClaudeRunning: false }, PenState.Idle],
        [{ hasClone: true, isContainerRunning: false, isClaudeRunning: false }, PenState.Stopped],
        [{ hasClone: false, isContainerRunning: false, isClaudeRunning: false }, PenState.Removed],
        [{ hasClone: false, isContainerRunning: true, isClaudeRunning: true }, PenState.Active],
    ])('%j is %s', (facts, state) => {
        expect(determinePenState(facts)).toBe(state);
    });
});
