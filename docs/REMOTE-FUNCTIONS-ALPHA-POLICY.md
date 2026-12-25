# Remote functions

The adapter does not support SvelteKit's [remote functions](https://svelte.dev/docs/kit/remote-functions), in both
modes. The build stops when it finds them, so that no site goes online with calls that nothing answers.

Remote functions are server code that the browser can call. SvelteKit makes generated server HTTP endpoints for
them, and those need three things that this adapter cannot promise yet: PHP has to know the addresses, check the
requests, and pass them on.

## What the build looks for

- The option `kit.experimental.remoteFunctions`, which has to stay off.
- Files named `.remote.js`, `.remote.ts`, `.remote.mjs`, `.remote.mts`, `.remote.cjs` or `.remote.cts`, also with
  `.svelte` in front of the last part.

`event.platform.php.remoteFunctions.supported` is `false`, for code that wants to know.

Use a [PHP endpoint](PHP-ROUTES.md#endpoints), a [form](PHP-ROUTES.md#forms) or, in `js-ssr` mode, a `+server.js` in
their place. An app that depends on remote functions needs another adapter, such as the one for Node.

## What support would take

- A test app with `kit.experimental.remoteFunctions = true`, that uses `query`, `form`, `command` and `prerender`, or a
  documented choice of these.
- Addresses for them in the router, with tests of the path and of requests that are refused.
- A description of what works in `php-static` and in `js-ssr`.
- Hosted PHP smoke proof: the same calls on a real host.

The scripts of this repository know this decision as `remote-functions-alpha-policy`, and its evidence as
`remoteFunctionsAlphaPolicyProof`. `bun run verify:remote-functions` checks that the adapter, this page and the package
still agree.
