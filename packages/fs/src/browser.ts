import {
  normalizePath,
  requireEntryPath,
  type Entry,
  type FsAdapter,
  type Stat,
} from "./core.js";

interface FileLike {
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

interface WritableCloseLike {
  close(): Promise<void>;
  abort(): Promise<void>;
}

interface WritableLike extends WritableCloseLike {
  write(data: Uint8Array): Promise<void>;
}

export interface FileSystemFileHandleLike {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<FileLike>;
  createWritable(): Promise<WritableCloseLike>;
}

export interface FileSystemDirectoryHandleLike {
  readonly kind: "directory";
  readonly name: string;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileSystemDirectoryHandleLike>;
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileSystemFileHandleLike>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  entries(): AsyncIterableIterator<
    [string, FileSystemFileHandleLike | FileSystemDirectoryHandleLike]
  >;
}

export function browserAdapter(root: FileSystemDirectoryHandleLike): FsAdapter {
  const segments = (path: string) =>
    normalizePath(path).split("/").filter(Boolean);

  async function directory(path: string, create = false) {
    let result = root;
    for (const name of segments(path)) {
      result = await result.getDirectoryHandle(name, { create });
    }
    return result;
  }

  async function parent(path: string, create = false) {
    const parts = segments(requireEntryPath(path));
    const name = parts.pop();
    if (!name) throw new Error(`not an entry: ${path}`);
    return { directory: await directory(parts.join("/"), create), name };
  }

  async function find(path: string) {
    const location = await parent(path);
    for await (const [name, handle] of location.directory.entries()) {
      if (name === location.name) return handle;
    }
    throw new Error(`ENOENT: ${path}`);
  }

  async function copy(
    source: FileSystemFileHandleLike | FileSystemDirectoryHandleLike,
    destination: FileSystemDirectoryHandleLike,
    name: string,
  ): Promise<void> {
    if (source.kind === "file") {
      const output = await destination.getFileHandle(name, { create: true });
      const writable = (await output.createWritable()) as WritableLike;
      try {
        await writable.write(new Uint8Array(await (await source.getFile()).arrayBuffer()));
        await writable.close();
      } catch (error) {
        await writable.abort().catch(() => {});
        throw error;
      }
      return;
    }
    const output = await destination.getDirectoryHandle(name, { create: true });
    for await (const [childName, child] of source.entries()) {
      await copy(child, output, childName);
    }
  }

  return {
    async readFile(path): Promise<Uint8Array> {
      const location = await parent(path);
      const file = await (await location.directory.getFileHandle(location.name)).getFile();
      return new Uint8Array(await file.arrayBuffer());
    },

    async readdir(path): Promise<Entry[]> {
      const output: Entry[] = [];
      for await (const [name, handle] of (await directory(path)).entries()) {
        output.push({
          name,
          isDirectory: handle.kind === "directory",
          isFile: handle.kind === "file",
        });
      }
      return output;
    },

    async stat(path): Promise<Stat> {
      if (normalizePath(path) === "") return { isDirectory: true, isFile: false };
      const handle = await find(path);
      if (handle.kind === "directory") return { isDirectory: true, isFile: false };
      return {
        isDirectory: false,
        isFile: true,
        size: (await handle.getFile()).size,
      };
    },

    async writeFile(path, contents): Promise<void> {
      const location = await parent(path, true);
      const file = await location.directory.getFileHandle(location.name, {
        create: true,
      });
      const writable = (await file.createWritable()) as WritableLike;
      try {
        await writable.write(contents);
        await writable.close();
      } catch (error) {
        await writable.abort().catch(() => {});
        throw error;
      }
    },

    async move(from, to): Promise<void> {
      const source = await find(from);
      const destination = await parent(to, true);
      try {
        await find(to);
        throw new Error(`move target already exists: ${to}`);
      } catch (error) {
        if (!(error instanceof Error) || !error.message.startsWith("ENOENT:")) {
          throw error;
        }
      }
      try {
        await copy(source, destination.directory, destination.name);
        const sourceLocation = await parent(from);
        await sourceLocation.directory.removeEntry(sourceLocation.name, {
          recursive: true,
        });
      } catch (error) {
        await destination.directory
          .removeEntry(destination.name, { recursive: true })
          .catch(() => {});
        throw error;
      }
    },

    async remove(path): Promise<void> {
      const location = await parent(path);
      await location.directory.removeEntry(location.name, { recursive: true });
    },
  };
}
