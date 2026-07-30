export interface Entry {
  name: string;
  isDirectory: boolean;
  isFile: boolean;
}

export interface Stat {
  isDirectory: boolean;
  isFile: boolean;
  size?: number;
}

/** A filesystem rooted at one workspace. Every path is workspace-relative. */
export interface FsAdapter {
  readFile(path: string): Promise<Uint8Array>;
  readdir(path: string): Promise<Entry[]>;
  stat(path: string): Promise<Stat>;
  writeFile(path: string, contents: Uint8Array): Promise<void>;
  move(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
}

/** Normalize a workspace-relative path and reject paths that can escape it. */
export function normalizePath(path: string): string {
  if (path.includes("\0") || /^(?:[/\\]|[A-Za-z]:[/\\])/.test(path)) {
    throw new Error(`path must be workspace-relative: ${path}`);
  }

  const output: string[] = [];
  for (const segment of path.replaceAll("\\", "/").split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") throw new Error(`path escapes workspace: ${path}`);
    output.push(segment);
  }
  return output.join("/");
}

export function joinPath(...parts: string[]): string {
  return normalizePath(parts.filter(Boolean).join("/"));
}

const UTF8 = new TextDecoder("utf-8", { fatal: false });

export function decodeText(bytes: Uint8Array): string {
  return UTF8.decode(bytes);
}

export function requireEntryPath(path: string): string {
  const normalized = normalizePath(path);
  if (normalized === "") throw new Error("operation requires a non-root path");
  return normalized;
}
