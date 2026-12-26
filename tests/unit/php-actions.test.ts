import { describe, expect, it } from 'vitest';
import { parse } from 'devalue';
import { serve, type SiteOptions } from '../helpers/php-site.ts';

/** `include.marker` shows that the app's files were loaded, `handler.marker` that an action ran. */
const form = `<?php
touch(__DIR__ . '/include.marker');
function load(array $event): array { return ['loaded' => $event['request']->method]; }
function action_default(array $event) {
	touch(__DIR__ . '/handler.marker');
	$value = $event['post']['value'] ?? '';
	if ($value === 'fail') return sk_fail(422, ['error' => 'invalid', 'value' => 'fail']);
	if ($value === 'fail-default') return ['type' => 'failure', 'data' => ['error' => 'default failure']];
	if ($value === 'raw') return ['echo' => 'raw'];
	if ($value === 'nothing') return null;
	if ($value === 'redirect') sk_redirect(303, '/destination');
	if ($value === 'header') { header('Location: /destination', true, 302); exit; }
	if ($value === 'error') sk_error(409, ['message' => 'conflict']);
	if ($value === 'returned-error') return ['type' => 'error', 'status' => 410, 'error' => ['message' => 'gone', 'code' => 'GONE']];
	if ($value === 'unexpected') throw new RuntimeException('secret internal exception detail');
	return ['type' => 'success', 'data' => ['echo' => $value, 'when' => new DateTimeImmutable('@0'), 'nested' => ['ok' => true]]];
}
function action_save(array $event) { return ['saved' => $event['formData']]; }
`;
const files = {
	'forms/[id]/+page.svelte': '',
	'forms/[id]/+page.server.php': form,
	'+page.svelte': '',
	'+page.server.php': form
};
const pages = {
	'/': { prerendered: ['/'] },
	'/forms/[id]': { prerendered: ['/forms/fixed'] }
};
const start = (options: SiteOptions & { env?: NodeJS.ProcessEnv } = {}) =>
	serve(files, pages, options);

/** SvelteKit 2 and 3 parse a JSON envelope, and then the data inside of it. */
function deserialize(text: string) {
	const result = JSON.parse(text);
	if (result.data) result.data = parse(result.data);
	return result;
}

describe('the result of a form action, for use:enhance', () => {
	it.each(['', '/sites/cos'])(
		'has its data, status and the address of the form, base path "%s"',
		async (base) => {
			const { submit } = await start({ base });
			const { status, text, headers } = await submit(
				'/forms/order-123?keep=one&%2Fsave=&keep=two',
				{ a: '1' },
				{ enhance: true }
			);
			expect([status, headers.get('cache-control')]).toEqual([200, 'private, no-store']);
			expect(typeof JSON.parse(text).data).toBe('string');
			expect(deserialize(text)).toEqual({
				type: 'success',
				status: 200,
				location: `${base}/forms/order-123?keep=one&keep=two`,
				data: { saved: { a: '1' } }
			});
			// Pages from the build are asked in the same way as those with other parameters.
			for (const address of ['/', '/forms/fixed']) {
				const { text } = await submit(address, { value: 'hello' }, { enhance: true });
				expect(deserialize(text)).toEqual({
					type: 'success',
					status: 200,
					location: base + address,
					data: { echo: 'hello', when: new Date(0), nested: { ok: true } }
				});
			}
		}
	);

	it('covers everything that an action can return or throw', async () => {
		const { submit } = await start();
		const send = async (value: string) => {
			const { status, text } = await submit('/forms/a?tab=1', { value }, { enhance: true });
			expect(text).not.toContain('secret');
			const { location, ...result } = deserialize(text);
			return [status, result, location];
		};
		const here = '/forms/a?tab=1';
		expect(await send('fail')).toEqual([
			422,
			{ type: 'failure', status: 422, data: { error: 'invalid', value: 'fail' } },
			here
		]);
		expect(await send('fail-default')).toEqual([
			400,
			{ type: 'failure', status: 400, data: { error: 'default failure' } },
			here
		]);
		expect(await send('raw')).toEqual([
			200,
			{ type: 'success', status: 200, data: { echo: 'raw' } },
			here
		]);
		expect(await send('nothing')).toEqual([
			200,
			{ type: 'success', status: 204, data: null },
			here
		]);
		expect(await send('redirect')).toEqual([
			200,
			{ type: 'redirect', status: 303 },
			'/destination'
		]);
		expect(await send('header')).toEqual([200, { type: 'redirect', status: 302 }, '/destination']);
		for (const [value, status, error] of [
			['error', 409, { message: 'conflict' }],
			['returned-error', 410, { message: 'gone', code: 'GONE' }],
			['unexpected', 500, { message: 'Internal Error' }]
		] as const) {
			expect(await send(value)).toEqual([
				status,
				{ type: 'error', status, error: { status, ...error } },
				here
			]);
		}
	});

	it('names the address that the form was sent to', async () => {
		const { submit } = await start({ base: '/sites/cos' });
		const location = async (address: string) =>
			deserialize((await submit(address, {}, { enhance: true })).text).location;
		// A browser would read `//` at the start as another site.
		expect(await location('/forms/elsewhere?/save&next=%2Fview')).toBe(
			'/sites/cos/forms/elsewhere?next=%2Fview'
		);
		// Every copy of the action's name goes, and the names of other actions stay.
		expect(
			await location(
				'/forms/a?keep=one&%2Fsave=first&keep=two&/save=second&%2Fother=leave&%2fsave=third'
			)
		).toBe('/sites/cos/forms/a?keep=one&keep=two&%2Fother=leave');

		const { submit: submitAtRoot } = await start();
		const { text } = await submitAtRoot('//forms/a?/save&next=1', {}, { enhance: true });
		expect(deserialize(text).location).toBe('/.//forms/a?next=1');
		const backslash = await submitAtRoot('/\\forms/a?/save&next=1', {}, { enhance: true });
		expect(deserialize(backslash.text).location).toBe('/.//forms/a?next=1');
	});

	it('tells when there is no such action, before any of them runs', async () => {
		const { submit, has } = await serve(
			{
				...files,
				'about/+page.svelte': '',
				'news/+page.svelte': '',
				'news/+page.server.php': '<?php function load() { return []; }'
			},
			{ ...pages, '/about': { prerendered: ['/about'] }, '/news': { prerendered: ['/news'] } }
		);
		const missing = await submit('/forms/a?/missing&tab=1', {}, { enhance: true });
		expect([missing.status, deserialize(missing.text)]).toEqual([
			404,
			{
				type: 'error',
				status: 404,
				location: '/forms/a?tab=1',
				error: { status: 404, message: 'Action not found' }
			}
		]);
		expect(has('_protected/handler.marker')).toBe(false);
		for (const address of ['/about', '/news']) {
			const { status, headers, text } = await submit(address, {}, { enhance: true });
			expect([status, headers.get('allow'), JSON.parse(text)], address).toMatchObject([
				405,
				'GET',
				{
					type: 'error',
					status: 405,
					error: { message: 'POST method not allowed. No form actions exist for this page' }
				}
			]);
		}
	});
});

describe('a form that is sent without JavaScript', () => {
	it('gets the page, with the result and status of the action', async () => {
		const { origin, open } = await start();
		const send = async (value: string, address = '/forms/fixed') => {
			const { status, options } = await open(address, {
				method: 'POST',
				headers: { origin, accept: 'text/html' },
				body: new URLSearchParams({ value })
			});
			return { status, form: options!.form, clientStatus: options!.status, data: options!.data };
		};
		expect(await send('hello')).toEqual({
			status: 200,
			form: { echo: 'hello', when: new Date(0), nested: { ok: true } },
			clientStatus: undefined,
			data: [null, { type: 'data', data: { loaded: 'POST' }, uses: { url: 1 } }].map(
				(node) => node && { ...node, uses: expect.anything() }
			)
		});
		expect(await send('fail', '/')).toMatchObject({
			status: 422,
			form: { error: 'invalid', value: 'fail' },
			clientStatus: 422
		});
		expect(await send('nothing')).toMatchObject({ status: 200, form: null });
	});

	it('gets the redirect or the error of the action', async () => {
		const { submit } = await serve(files, pages, {
			errorTemplate: '<h1>%sveltekit.status%: %sveltekit.error.message%</h1>'
		});
		expect(await submit('/', { value: 'redirect' })).toMatchObject({
			status: 303,
			location: '/destination'
		});
		expect(await submit('/', { value: 'header' })).toMatchObject({
			status: 302,
			location: '/destination'
		});
		const conflict = await submit('/', { value: 'error' });
		expect(conflict.headers.get('cache-control')).toBe('private, no-store');
		expect(conflict).toMatchObject({
			status: 409,
			text: '<h1>409: conflict</h1>'
		});
		expect(await submit('/', { value: 'unexpected' })).toMatchObject({
			status: 500,
			text: '<h1>500: Internal Error</h1>'
		});
		expect(await submit('/?/missing')).toMatchObject({
			status: 404,
			text: '<h1>404: Action not found</h1>'
		});
	});

	it('gets JSON when it asks for it', async () => {
		const { submit } = await start();
		const { status, text } = await submit(
			'/',
			{ value: 'json' },
			{ headers: { accept: 'application/json' } }
		);
		expect([status, JSON.parse(text)]).toMatchObject([
			200,
			{ type: 'success', data: { echo: 'json', nested: { ok: true } } }
		]);
	});
});

describe('the fields of a form', () => {
	it('reach the action from every kind of form, and from JSON', async () => {
		const show = `<?php
function action_default(array $event) {
	$file = $event['files']['file'] ?? null;
	return [
		'post' => $event['post'],
		'body' => $event['body'],
		'raw' => $event['rawBody'],
		'form' => array_diff_key($event['formData'], ['file' => 1]),
		'file' => $file ? [$file['name'], file_get_contents($file['tmp_name'])] : null,
		'title' => $event['request']->formData()['title'] ?? null
	];
}
`;
		const { submit, request, origin } = await serve(
			{ '+page.svelte': '', '+page.server.php': show },
			{ '/': { prerendered: ['/'] } }
		);
		const encoded = deserialize((await submit('/', { title: 'A b' }, { enhance: true })).text).data;
		expect(encoded).toEqual({
			post: { title: 'A b' },
			body: { title: 'A b' },
			raw: 'title=A+b',
			form: { title: 'A b' },
			file: null,
			title: 'A b'
		});
		const fields = new FormData();
		fields.set('title', 'A');
		fields.append('tags[]', 'one');
		fields.append('tags[]', 'two');
		fields.set('file', new Blob(['content']), 'name.txt');
		const multipart = deserialize((await submit('/', fields, { enhance: true })).text).data;
		expect(multipart).toMatchObject({
			post: { title: 'A', tags: ['one', 'two'] },
			file: ['name.txt', 'content'],
			title: 'A'
		});
		for (const [type, body, post] of [
			['application/json', '{"title":"A"}', { title: 'A' }],
			['text/plain', 'just text', { _body: 'just text' }]
		] as const) {
			const response = await request('/', {
				method: 'POST',
				headers: { origin, 'content-type': type, 'x-sveltekit-action': 'true' },
				body
			});
			expect(deserialize(await response.text()).data).toMatchObject({ post, raw: body });
		}
	});
});

describe('requests that no part of the app gets to see', () => {
	const untouched = ({ has }: { has(file: string): boolean }) => {
		expect(has('_protected/include.marker')).toBe(false);
		expect(has('_protected/handler.marker')).toBe(false);
	};

	it('come from another site, or do not say where from', async () => {
		const site = await start();
		for (const address of ['/', '/forms/fixed', '/forms/7', '/forms/7?/save', '/__data.php']) {
			for (const origin of ['https://attacker.example', 'null', undefined]) {
				const response = await site.request(address, {
					method: 'POST',
					headers: { accept: 'application/json', ...(origin && { origin }) },
					body: new URLSearchParams({ note: 'test' })
				});
				expect(response.status, `${address} ${origin}`).toBe(403);
			}
		}
		for (const method of ['PUT', 'PATCH', 'DELETE']) {
			const headers = { origin: 'https://attacker.example' };
			const response = await site.request('/', { method, headers, body: 'x=1' });
			expect(response.status, method).toBe(403);
		}
		untouched(site);
	});

	it('cannot be checked, because SK_ORIGIN is not set', async () => {
		const site = await start({ env: { SK_ORIGIN: '' } });
		const { status, text } = await site.submit('/');
		expect([status, text]).toEqual([400, 'Invalid request origin configuration']);
		untouched(site);
		// Reading a page needs no origin.
		expect((await site.ask('/')).status).toBe(200);
	});

	it.each(['0', '-1', 'unbounded', '9223372036854775807'])(
		'could be of any size, because SK_BODY_SIZE_LIMIT is %s',
		async (limit) => {
			const site = await start({ env: { SK_BODY_SIZE_LIMIT: limit } });
			expect((await site.submit('/')).status).toBe(500);
			untouched(site);
		}
	);

	it('are larger than SK_BODY_SIZE_LIMIT', async () => {
		const site = await start({ env: { SK_BODY_SIZE_LIMIT: '4' } });
		const headers = { origin: site.origin, 'content-type': 'application/json' };
		const large = await site.request('/', { method: 'POST', headers, body: '12345' });
		expect(large.status).toBe(413);
		const chunked = (body: string) =>
			site.raw('/', {
				method: 'POST',
				headers: { ...headers, 'transfer-encoding': 'chunked' },
				body
			});
		expect((await chunked('12345')).status).toBe(413);
		untouched(site);
		expect((await chunked('1234')).status).toBe(200);
		const fits = await site.request('/', { method: 'POST', headers, body: '1234' });
		expect(fits.status).toBe(200);
	});

	it('exceed PHP file limits in a nested field, while empty file inputs remain optional', async () => {
		const site = await serve(files, pages, { php: ['-d', 'upload_max_filesize=4'] });
		const send = (name: string, content: string, max?: number) => {
			const data = new FormData();
			if (max) data.set('MAX_FILE_SIZE', String(max));
			data.set('docs[items][0]', new Blob(['ok']), 'readme.txt');
			data.set('docs[items][1]', new Blob([content]), name);
			return site.submit('/', data);
		};
		expect((await send('file.txt', '12345')).status).toBe(413);
		expect((await send('file.txt', '1234', 3)).status).toBe(413);
		untouched(site);
		expect((await send('', '')).status).toBe(200);
		expect((await send('file.txt', '1234')).status).toBe(200);
	});
});

describe('the origin of a form', () => {
	it('is the one that SK_ORIGIN names, in any spelling', async () => {
		const { submit, has } = await start({ env: { SK_ORIGIN: 'https://forms.example:443' } });
		const body = new FormData();
		body.set('note', 'same-origin');
		const headers = { origin: 'https://forms.example' };
		expect((await submit('/?/save', body, { headers })).status).toBe(200);
		expect(has('_protected/include.marker')).toBe(true);
	});

	it('can come from the config of SvelteKit, unless SK_ORIGIN is set', async () => {
		const origin = 'https://built.example';
		const from = async (env: NodeJS.ProcessEnv, sender: string) => {
			const { submit } = await start({ origin, env });
			return (await submit('/', {}, { headers: { origin: sender } })).status;
		};
		expect(await from({ SK_ORIGIN: '' }, origin)).toBe(200);
		expect(await from({ SK_ORIGIN: '' }, 'https://other.example')).toBe(403);
		expect(await from({ SK_ORIGIN: 'https://host.example' }, 'https://host.example')).toBe(200);
		expect(await from({ SK_ORIGIN: 'https://host.example' }, origin)).toBe(403);
	});

	it('can be that of another site, which the config of SvelteKit trusts', async () => {
		const pay = 'https://pay.example';
		const some = await start({ csrf: { trustedOrigins: [pay] } });
		const from = async ({ submit }: typeof some, origin: string) =>
			(await submit('/', {}, { headers: { origin } })).status;
		expect([await from(some, pay), await from(some, some.origin)]).toEqual([200, 200]);
		expect(await from(some, 'https://other.example')).toBe(403);
		const unset = await start({ csrf: { trustedOrigins: [pay] }, env: { SK_ORIGIN: '' } });
		expect([await from(unset, pay), await from(unset, unset.origin)]).toEqual([200, 400]);
	});

	it.each([{ trustedOrigins: ['*'] }, { checkOrigin: false }])(
		'does not matter with csrf: %j',
		async (csrf) => {
			const { submit, request } = await start({ csrf, env: { SK_ORIGIN: '' } });
			const headers = { origin: 'https://other.example' };
			expect((await submit('/', {}, { headers })).status).toBe(200);
			expect((await request('/', { method: 'POST', body: 'a=1' })).status).toBe(200);
		}
	);

	it('may be missing when SK_ALLOW_MISSING_ORIGIN says so, but not be null', async () => {
		const { request } = await start({ env: { SK_ALLOW_MISSING_ORIGIN: '1' } });
		const send = async (headers: Record<string, string>) =>
			(await request('/', { method: 'POST', headers, body: 'note=1' })).status;
		expect(await send({ origin: 'null' })).toBe(403);
		expect(await send({})).toBe(200);
	});
});
