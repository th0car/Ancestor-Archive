import { readdir, realpath } from "node:fs/promises";
import path from "node:path";

export async function ensureDirectoryExists(targetPath: string, label: string): Promise<void> {
  try {
    const stats = await readdir(targetPath, { withFileTypes: true });
    void stats;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Unable to read ${label} ${targetPath}: ${message}`);
  }
}

export async function resolvedPath(target: string): Promise<string> {
  let current = path.resolve(target);
  const missing: string[] = [];
  while (true) {
    try {
      return path.join(await realpath(current), ...missing.reverse());
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      const parent = path.dirname(current);
      if (parent === current) throw error;
      missing.push(path.basename(current));
      current = parent;
    }
  }
}

export async function ensureSafeOutput(outputDir: string, sources: string[]): Promise<void> {
  const output = await resolvedPath(outputDir);
  for (const source of sources) {
    const input = await resolvedPath(source);
    const isWithin = (child: string, parent: string): boolean => {
      const relative = path.relative(parent, child);
      return (
        relative === "" ||
        (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))
      );
    };
    if (isWithin(output, input) || isWithin(input, output)) {
      throw new Error(
        `Output directory ${outputDir} overlaps source directory ${source}; refusing to delete it.`,
      );
    }
  }
}
