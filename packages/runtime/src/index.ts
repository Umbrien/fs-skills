export const RUNTIME_FORMAT_VERSION = 1 as const;

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export type RuntimeRequest = {
  formatVersion: typeof RUNTIME_FORMAT_VERSION;
  id: string;
  operationId: string;
  createdAt: string;
  input: JsonValue;
  retryOf?: string;
};

export type RuntimeResponse = {
  formatVersion: typeof RUNTIME_FORMAT_VERSION;
  requestId: string;
  operationId: string;
  startedAt: string;
  completedAt: string;
  output: JsonValue;
};

export type RuntimeFailure = {
  formatVersion: typeof RUNTIME_FORMAT_VERSION;
  requestId: string;
  operationId: string;
  startedAt: string;
  finishedAt: string;
  code: string;
  message: string;
  stderr?: string;
};
