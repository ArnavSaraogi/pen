import { describe, expect, it } from 'vitest';
import { determinePenState } from './read-pen-status.js';
import { ContainerPresence, PenState } from './types.js';

describe('pen states', () => {
    it.each([
        [{ hasClone: true, container: ContainerPresence.Running, isClaudeRunning: true }, PenState.Active],
        [{ hasClone: true, container: ContainerPresence.Running, isClaudeRunning: false }, PenState.Idle],
        [{ hasClone: true, container: ContainerPresence.Stopped, isClaudeRunning: false }, PenState.Stopped],
        [{ hasClone: true, container: ContainerPresence.Missing, isClaudeRunning: false }, PenState.Stopped],
        [{ hasClone: false, container: ContainerPresence.Missing, isClaudeRunning: false }, PenState.Removed],
    ])('%j is %s', (facts, state) => {
        expect(determinePenState(facts)).toBe(state);
    });
});
