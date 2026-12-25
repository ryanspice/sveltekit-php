/** What a load reads of the request, in the form SvelteKit's client expects in a page's data. */
export interface LoadUses {
    url?: 1;
    params?: 1;
    route?: 1;
    parent?: 1;
}
/**
 * Find out when the client has to run a load again. JavaScript loads are watched while they run. PHP
 * passes the event as a plain array, so this reads the source, and assumes the most when in doubt:
 * that costs a request, while the opposite would show data of the page before.
 */
export declare function findUses(source: string, load: string): LoadUses;
