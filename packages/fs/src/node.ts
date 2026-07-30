import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  normalizePath,
  requireEntryPath,
  type Entry,
  type FsAdapter,
  type Stat,
} from "./core.js";

export function nodeAdapter(root: string): FsAdapter {
  const workspace = resolve(root);
  const local = (path: string) => resolve(workspace, normalizePath(path));
  const entry = (path: string) => resolve(workspace, requireEntryPath(path));

  return {
    async readFile(path): Promise<Uint8Array> {
      return readFile(local(path));
    },

    async readdir(path): Promise<Entry[]> {
      return (await readdir(local(path), { withFileTypes: true })).map((item) => ({
        name: item.name,
        isDirectory: item.isDirectory(),
        isFile: item.isFile(),
      }));
    },

    async stat(path): Promise<Stat> {
      const value = await stat(local(path));
      return {
        isDirectory: value.isDirectory(),
        isFile: value.isFile(),
        size: value.size,
      };
    },

    async writeFile(path, contents): Promise<void> {
      const target = entry(path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, contents);
    },

    async move(from, to): Promise<void> {
      const target = entry(to);
      await stat(target).then(
        () => {
          throw new Error(`move target already exists: ${to}`);
        },
        (error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
        },
      );
      await mkdir(dirname(target), { recursive: true });
      await rename(entry(from), target);
    },

    async remove(path): Promise<void> {
      await rm(entry(path), { recursive: true });
    },
  };
}
