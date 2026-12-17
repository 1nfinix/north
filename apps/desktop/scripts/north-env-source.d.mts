/**
 * Select the external-only settings file for every North installer.
 * @param env - Packaging environment.
 * @returns Validated settings file.
 */
export function resolveNorthEnvSource(env?: NodeJS.ProcessEnv): string
