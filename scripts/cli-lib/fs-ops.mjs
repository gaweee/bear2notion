/**
 * Filesystem operations for CLI - directory listing and file discovery
 */

import fs from 'fs/promises';
import path from 'path';

const ROOT = process.cwd();
const INPUTS_DIR = path.resolve(ROOT, 'inputs');
const OUTPUTS_DIR = path.resolve(ROOT, 'outputs');

/**
 * List directories under /inputs
 */
export async function listInputTypes() {
  try {
    const dirents = await fs.readdir(INPUTS_DIR, { withFileTypes: true });
    return dirents
      .filter(d => d.isDirectory())
      .map(d => d.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/**
 * List JSON export files under /outputs
 */
export async function listExportFiles() {
  try {
    const dirents = await fs.readdir(OUTPUTS_DIR, { withFileTypes: true });
    return dirents
      .filter(d => d.isFile())
      .map(d => d.name)
      .filter(name => name.endsWith('.json'))
      .sort((a, b) => a.localeCompare(b))
      .map(name => path.resolve(OUTPUTS_DIR, name));
  } catch {
    return [];
  }
}

export { ROOT, INPUTS_DIR, OUTPUTS_DIR };
