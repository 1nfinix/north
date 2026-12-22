import { lstatSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Stable identifier for all North installations. */
export const northAppId = 'io.github.1nfinix.north'

/**
 * Reject legacy or deployment-specific identities before invoking platform packaging tools.
 * @param {NodeJS.ProcessEnv} env - Selected packaging settings.
 */
export function checkNorthAppId(env) {
  if (env.DSH_DESKTOP_APP_ID !== northAppId) throw new Error(`North requires DSH_DESKTOP_APP_ID=${northAppId}`)
}

const external = fileURLToPath(new URL('../resources/north.env.external', import.meta.url))

/**
 * Package only the two public defaults. Never fall back to a local deployment.
 * @param {NodeJS.ProcessEnv} env - Packaging environment.
 * @returns {string} Validated external settings path.
 */
export function resolveNorthEnvSource(env = process.env) {
  if (env.NORTH_DEV_BUILD !== undefined) throw new Error('North Dev was merged into North. Unset NORTH_DEV_BUILD.')
  for (const file of new Set([external, env.NORTH_ENV_PATH ?? external])) {
    if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()
      || readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== 'NORTH_ENVIRONMENT=external\nNORTH_LAN_ONLY=0\n') {
      throw new Error('NORTH_ENV_PATH must contain only the external defaults')
    }
  }
  return external
}
