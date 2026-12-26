import type { AdapterOptions, Builder, BuildIdentityContract } from '../types.js';
export declare const DEFAULT_BUILD_IDENTITY_EXTENSIONS: string[];
export declare const REMOTE_FUNCTIONS_ALPHA_POLICY_MARKER = "remote-functions-alpha-policy";
export declare const REMOTE_FUNCTIONS_UNSUPPORTED_MESSAGE = "sveltekit-php: SvelteKit remote functions are not supported by the PHP runtime. Remote functions generate server HTTP endpoints that are not mapped through the PHP router. Disable kit.experimental.remoteFunctions and remove .remote.* files, or use a Node/edge adapter until remote-functions-alpha-policy has fixture proof.";
export declare const REMOTE_FUNCTION_FILE_RE: RegExp;
export type ResolvedBuildIdentityContract = Required<Pick<BuildIdentityContract, 'required' | 'forbidden' | 'extensions'>> & Pick<BuildIdentityContract, 'name'>;
/** Both can be relative to the working directory. */
export declare function isInside(parent: string, child: string): boolean;
export declare function isInsideOrSame(parent: string, child: string): boolean;
export declare function collectRemoteFunctionFiles(root: string, read?: (root: string, skip?: ReadonlySet<string>) => Promise<Map<string, import("fs").Dirent<string>[]>>): Promise<string[]>;
export declare function assertRemoteFunctionsUnsupported(builder: Builder, read?: (root: string, skip?: ReadonlySet<string>) => Promise<Map<string, import("fs").Dirent<string>[]>>): Promise<void>;
export declare function normalizeMarkerList(value: unknown): string[];
export declare function normalizeSafeExternalRoots(value: string | undefined): string[];
export declare function resolveBuildIdentityContract(buildIdentity: AdapterOptions['buildIdentity']): ResolvedBuildIdentityContract | null;
export declare function verifyBuildIdentityContract(outDir: string, contract: ResolvedBuildIdentityContract, builder: Builder): Promise<void>;
export declare function normalizeRouteIdSegments(routeId: string): string[];
export declare function isRouteParamSegment(segment: string): boolean;
export declare function validateReservedRouteIds(routes: Array<{
    id: string;
}>, strict: boolean, builder: Builder): void;
/**
 * Every build empties its folders first. Stop one that would empty something else: a disk, the project or
 * a folder around it, its sources, or a folder of the system or of the user. For the last ones, it makes
 * no difference that SVELTEKIT_PHP_SAFE_EXTERNAL_ROOTS names them.
 */
export declare function assertSafeBuildTarget(target: string, label: string, sources: string[]): void;
