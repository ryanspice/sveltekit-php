import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { writeConsumerWorkspace } from '../../scripts/utils/install-consumer.mjs';
import { fixture } from '../helpers/runtime-security.ts';

it('isolates consumer resolution while sharing pnpm package links', async () => {
	const { root } = fixture();
	await writeConsumerWorkspace(root);
	const workspace = path.join(root, 'pnpm-workspace.yaml');
	expect(await readFile(workspace, 'utf8')).toBe('enableGlobalVirtualStore: true\n');
	await writeFile(workspace, 'engineStrict: false\n');
	await expect(writeConsumerWorkspace(root)).rejects.toMatchObject({ code: 'EEXIST' });
	expect(await readFile(workspace, 'utf8')).toBe('engineStrict: false\n');
});
