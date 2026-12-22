import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import * as docker from '../../src/integrations/docker/index.js';
import { OLD_IMAGES, deleteUnusedOldImages } from '../../src/modules/base-image/index.js';
import { runDocker } from './helpers/index.js';

describe('old base images', () => {
    const image = `${OLD_IMAGES}:test-${Math.random().toString(36).slice(2, 7)}`;
    let container = '';

    afterAll(() => {
        if (container !== '') runDocker('rm', '-f', container);
        if (runDocker('images', '--quiet', image) !== '') runDocker('rmi', image);
    });

    it('are deleted once no container uses them', async () => {
        execFileSync('sh', ['-c', `tar --create --files-from /dev/null | docker import - "${image}"`]);
        container = runDocker('create', image, '/nothing');
        await deleteUnusedOldImages();
        expect(await docker.findImageId(image)).toBeDefined();

        runDocker('rm', container);
        container = '';
        await deleteUnusedOldImages();
        expect(await docker.findImageId(image)).toBeUndefined();
    });
});
