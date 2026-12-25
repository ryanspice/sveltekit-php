import { version } from '../../package.json';
import npmLatest from '../../scripts/snapshots/npm-latest.json';

/** The release that all reports are about, such as `2.0.0-alpha.0`. */
export const alphaTarget = version;
/** `2.0.0-alpha`, for everything that is the same for all alphas of a release. */
export const alphaTrack = version.replace(/\.\d+$/, '');
/** `2.0.0`, the release that the alphas lead to. */
export const stableTarget = version.replace(/-.*$/, '');

/** The versions that npm had when the audit was written, as `name version`. */
export const npmVersions = (separator: string, group: 'packages' | 'adapters' = 'packages') =>
	Object.entries(npmLatest[group]).map(([name, { latest }]) => name + separator + latest);
