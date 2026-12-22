import type * as docker from '../../integrations/docker/index.js';

export enum PenLabel {
    Name = 'pen.name',
    Helper = 'pen.helper',
}

export type PenContainer = docker.Container;
