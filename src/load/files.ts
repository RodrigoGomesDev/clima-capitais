import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export type WriteStatus = 'created' | 'updated' | 'unchanged';

export async function sha256File(path: string): Promise<string> {
  return createHash('sha256').update(await readFile(path)).digest('hex');
}

/**
 * Promote a freshly written temp file to `target` only when its bytes differ.
 * Unchanged outputs are left untouched (same mtime, nothing for git to see), which is what
 * makes re-running a day a no-op. The rename is atomic, so readers never see half a file.
 */
export async function promote(tmp: string, target: string): Promise<{ status: WriteStatus; sha256: string }> {
  const sha256 = await sha256File(tmp);
  if (existsSync(target)) {
    if ((await sha256File(target)) === sha256) {
      await rm(tmp);
      return { status: 'unchanged', sha256 };
    }
    await rename(tmp, target);
    return { status: 'updated', sha256 };
  }
  await mkdir(dirname(target), { recursive: true });
  await rename(tmp, target);
  return { status: 'created', sha256 };
}

/** Deterministic JSON (2-space indent, trailing newline) written through `promote`. */
export async function writeJsonIfChanged(target: string, value: unknown): Promise<WriteStatus> {
  await mkdir(dirname(target), { recursive: true });
  const tmp = `${target}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`);
  return (await promote(tmp, target)).status;
}
