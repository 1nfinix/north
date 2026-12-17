/** Parser fixtures use private temporary directories with the test runner's ownership. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Read a parser fixture independent of platform ACLs.
 * @param directory - Temporary system configuration directory.
 * @returns Contents or undefined for the absent-file case.
 */
export function readNorthMachineFile(directory: string): string | undefined {
  const file = join(directory, 'north.env')
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined
}
