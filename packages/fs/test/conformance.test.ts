import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import {
  browserAdapter,
  type FileSystemDirectoryHandleLike,
  type FileSystemFileHandleLike,
} from "../src/browser.js";
import { decodeText, joinPath, normalizePath, type FsAdapter } from "../src/index.js";
import { memoryAdapter } from "../src/memory.js";
import { nodeAdapter } from "../src/node.js";

const encoder = new TextEncoder();
const roots: string[] = [];

async function nodeFs() {
  const root = await mkdtemp(join(tmpdir(), "fs-skills-"));
  roots.push(root);
  return nodeAdapter(root);
}

async function browserFs() {
  const root = await mkdtemp(join(tmpdir(), "fs-skills-browser-"));
  roots.push(root);
  return browserAdapter(new TestDirectoryHandle(root));
}

class TestFileHandle implements FileSystemFileHandleLike {
  readonly kind = "file";
  readonly name: string;

  constructor(private readonly path: string) {
    this.name = basename(path);
  }

  async getFile() {
    const contents = await readFile(this.path);
    return {
      size: contents.length,
      async arrayBuffer() {
        return Uint8Array.from(contents).buffer;
      },
    };
  }

  async createWritable() {
    let contents: Uint8Array | undefined;
    return {
      async write(value: Uint8Array) {
        contents = value;
      },
      close: async () => writeFile(this.path, contents ?? new Uint8Array()),
      async abort() {},
    };
  }
}

class TestDirectoryHandle implements FileSystemDirectoryHandleLike {
  readonly kind = "directory";
  readonly name: string;

  constructor(private readonly path: string) {
    this.name = basename(path);
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }) {
    const path = join(this.path, name);
    if (options?.create) await mkdir(path, { recursive: true });
    else if (!(await stat(path)).isDirectory()) throw new Error(`ENOTDIR: ${path}`);
    return new TestDirectoryHandle(path);
  }

  async getFileHandle(name: string, options?: { create?: boolean }) {
    const path = join(this.path, name);
    if (options?.create) await writeFile(path, await readFile(path).catch(() => new Uint8Array()));
    else if (!(await stat(path)).isFile()) throw new Error(`EISDIR: ${path}`);
    return new TestFileHandle(path);
  }

  async removeEntry(name: string, options?: { recursive?: boolean }) {
    await rm(join(this.path, name), { recursive: options?.recursive });
  }

  async *entries() {
    for (const entry of await readdir(this.path, { withFileTypes: true })) {
      yield [
        entry.name,
        entry.isDirectory()
          ? new TestDirectoryHandle(join(this.path, entry.name))
          : new TestFileHandle(join(this.path, entry.name)),
      ] as [string, TestDirectoryHandle | TestFileHandle];
    }
  }
}

afterAll(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

for (const [name, create] of [
  ["memory", async () => memoryAdapter()],
  ["node", nodeFs],
  ["browser", browserFs],
] as const) {
  describe(`${name} adapter`, () => {
    test("reads, lists, writes, moves, and removes workspace entries", async () => {
      const fs: FsAdapter = await create();
      await fs.writeFile("runs/live/status.txt", encoder.encode("Created\n"));
      expect(decodeText(await fs.readFile("runs/live/status.txt"))).toBe("Created\n");
      expect(await fs.readdir("runs")).toEqual([
        { name: "live", isDirectory: true, isFile: false },
      ]);
      expect(await fs.stat("runs/live/status.txt")).toMatchObject({
        isFile: true,
        size: 8,
      });
      await fs.move("runs/live", "archive/live");
      await expect(fs.stat("runs/live")).rejects.toThrow();
      expect(decodeText(await fs.readFile("archive/live/status.txt"))).toBe("Created\n");
      await fs.remove("archive/live");
      await expect(fs.stat("archive/live")).rejects.toThrow();
    });

    test("rejects paths outside the workspace", async () => {
      const fs = await create();
      await expect(fs.readFile("../secret")).rejects.toThrow("escapes workspace");
      await expect(fs.writeFile("/tmp/secret", encoder.encode("x"))).rejects.toThrow(
        "workspace-relative",
      );
    });
  });
}

test("normalizes workspace-relative paths", () => {
  expect(normalizePath("./runs//live\\status.txt")).toBe("runs/live/status.txt");
  expect(joinPath("", ".agents/skills")).toBe(".agents/skills");
});
