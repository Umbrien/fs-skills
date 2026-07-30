import {
  normalizePath,
  requireEntryPath,
  type Entry,
  type FsAdapter,
  type Stat,
} from "./core.js";

export function memoryAdapter(
  initial: Record<string, string | Uint8Array> = {},
): FsAdapter {
  const encoder = new TextEncoder();
  const files = new Map<string, Uint8Array>();
  const dirs = new Set<string>([""]);

  const addParents = (path: string) => {
    const segments = path.split("/");
    for (let i = 1; i < segments.length; i++) {
      dirs.add(segments.slice(0, i).join("/"));
    }
  };

  for (const [path, contents] of Object.entries(initial)) {
    const normalized = requireEntryPath(path);
    files.set(
      normalized,
      (typeof contents === "string" ? encoder.encode(contents) : contents).slice(),
    );
    addParents(normalized);
  }

  return {
    async readFile(path): Promise<Uint8Array> {
      const value = files.get(normalizePath(path));
      if (value === undefined) throw new Error(`ENOENT: ${path}`);
      return value.slice();
    },

    async readdir(path): Promise<Entry[]> {
      const directory = normalizePath(path);
      if (!dirs.has(directory)) throw new Error(`ENOTDIR: ${path}`);
      const prefix = directory === "" ? "" : `${directory}/`;
      const entries = new Map<string, Entry>();
      for (const candidate of dirs) {
        if (!candidate.startsWith(prefix) || candidate === directory) continue;
        const name = candidate.slice(prefix.length).split("/")[0];
        if (name) entries.set(name, { name, isDirectory: true, isFile: false });
      }
      for (const candidate of files.keys()) {
        if (!candidate.startsWith(prefix)) continue;
        const rest = candidate.slice(prefix.length);
        if (rest.includes("/")) continue;
        entries.set(rest, { name: rest, isDirectory: false, isFile: true });
      }
      return [...entries.values()];
    },

    async stat(path): Promise<Stat> {
      const normalized = normalizePath(path);
      const value = files.get(normalized);
      if (value) return { isDirectory: false, isFile: true, size: value.length };
      if (dirs.has(normalized)) return { isDirectory: true, isFile: false };
      throw new Error(`ENOENT: ${path}`);
    },

    async writeFile(path, contents): Promise<void> {
      const normalized = requireEntryPath(path);
      if (dirs.has(normalized)) throw new Error(`EISDIR: ${path}`);
      files.set(normalized, contents.slice());
      addParents(normalized);
    },

    async move(from, to): Promise<void> {
      const source = requireEntryPath(from);
      const target = requireEntryPath(to);
      if (files.has(target) || dirs.has(target)) {
        throw new Error(`move target already exists: ${to}`);
      }
      const sourceFile = files.get(source);
      if (sourceFile) {
        files.delete(source);
        files.set(target, sourceFile);
        addParents(target);
        return;
      }
      if (!dirs.has(source)) throw new Error(`ENOENT: ${from}`);
      addParents(`${target}/child`);
      for (const [path, contents] of [...files]) {
        if (path.startsWith(`${source}/`)) {
          files.delete(path);
          files.set(`${target}${path.slice(source.length)}`, contents);
        }
      }
      for (const path of [...dirs]) {
        if (path === source || path.startsWith(`${source}/`)) {
          dirs.delete(path);
          dirs.add(`${target}${path.slice(source.length)}`);
        }
      }
    },

    async remove(path): Promise<void> {
      const target = requireEntryPath(path);
      if (files.delete(target)) return;
      if (!dirs.has(target)) throw new Error(`ENOENT: ${path}`);
      for (const file of [...files.keys()]) {
        if (file.startsWith(`${target}/`)) files.delete(file);
      }
      for (const directory of [...dirs]) {
        if (directory === target || directory.startsWith(`${target}/`)) {
          dirs.delete(directory);
        }
      }
    },
  };
}
