/** Stable identifier for all North installations. */
export const northAppId: string

/**
 * Reject a different identifier before packaging.
 * @param env - Selected packaging settings.
 */
export function checkNorthAppId(env: NodeJS.ProcessEnv): void

/**
 * Select the external-only settings file for every North installer.
 * @param env - Packaging environment.
 * @returns Validated settings file.
 */
export function resolveNorthEnvSource(env?: NodeJS.ProcessEnv): string
