// On Windows, PHP's CLI server can fail at startup when OPcache cannot reserve
// the same address in concurrent processes. Local probes need a fresh build.
export const phpServerFlags = process.platform === 'win32' ? ['-d', 'opcache.enable=0'] : [];
