import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";

const exec = promisify(execFile);
const cli = fileURLToPath(
  new URL("../bin/fs-agent-runtime.mjs", import.meta.url),
);
let temporary = "";

afterEach(async () => {
  if (temporary !== "") {
    await rm(temporary, { recursive: true, force: true });
    temporary = "";
  }
});

async function runtime(...args: string[]) {
  const result = await exec(process.execPath, [cli, ...args]);
  return JSON.parse(result.stdout) as {
    ok: boolean;
    outcome: Record<string, unknown> | unknown[];
  };
}

async function setup() {
  temporary = await mkdtemp(join(tmpdir(), "nouter-runtime-"));
  const root = join(temporary, "runtime");
  const prompt = join(temporary, "prompt.md");
  const input = join(temporary, "input.json");
  await writeFile(prompt, "Answer using the meeting methodology.\n");
  await writeFile(input, JSON.stringify({ type: "message", text: "Hello" }));
  await runtime("init", "--root", root, "--prompt", prompt);
  return { root, input };
}

function successAgent(counter: string, root: string, delay = 0) {
  return `
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => input += chunk);
process.stdin.on("end", () => {
  setTimeout(() => {
    require("node:fs").appendFileSync(${JSON.stringify(counter)}, "1\\n");
    process.stdout.write(JSON.stringify({
      isolated: process.cwd() !== ${JSON.stringify(root)},
      sawWorkflow: input.includes("meeting methodology"),
      sawInput: input.includes("Hello")
    }));
  }, ${delay});
});
`;
}

describe("@fs-skills/runtime", () => {
  it("atomically queues, runs, exposes a structured response, and stays idempotent", async () => {
    const { root, input } = await setup();
    const calls = join(temporary, "calls");
    const agent = successAgent(calls, root);
    const sent = await runtime("send", "--root", root, "--input", input);
    const request = (sent.outcome as { request: { id: string } }).request;

    expect(
      await runtime("run", "--root", root, "--", process.execPath, "-e", agent),
    ).toMatchObject({
      ok: true,
      outcome: { processed: [{ id: request.id, status: "completed" }] },
    });
    expect(
      await runtime("run", "--root", root, "--", process.execPath, "-e", agent),
    ).toMatchObject({
      outcome: { processed: [] },
    });

    const listed = (await runtime("list", "--root", root)).outcome as Array<{
      state: string;
      response: { requestId: string; output: unknown };
    }>;
    expect(listed).toMatchObject([
      {
        state: "completed",
        response: {
          requestId: request.id,
          output: { isolated: true, sawWorkflow: true, sawInput: true },
        },
      },
    ]);
    expect(await readFile(calls, "utf8")).toBe("1\n");
  });

  it("keeps failed work and creates an explicit retry with a new id", async () => {
    const { root, input } = await setup();
    const sent = await runtime("send", "--root", root, "--input", input);
    const original = (
      sent.outcome as { request: { id: string; operationId: string } }
    ).request;
    const id = original.id;
    const failureAgent =
      'process.stderr.write("provider unavailable"); process.exit(7)';

    expect(
      await runtime(
        "run",
        "--root",
        root,
        "--",
        process.execPath,
        "-e",
        failureAgent,
      ),
    ).toMatchObject({
      outcome: {
        processed: [{ id, status: "failed", code: "agent.exit" }],
      },
    });
    const listed = (await runtime("list", "--root", root)).outcome;
    expect(listed).toMatchObject([
      {
        id,
        state: "failed",
        failure: { code: "agent.exit", stderr: "provider unavailable" },
      },
    ]);

    const retried = await runtime("retry", "--root", root, "--id", id);
    expect(retried).toMatchObject({
      outcome: {
        operationId: original.operationId,
        retryOf: id,
        input: { type: "message", text: "Hello" },
      },
    });
    expect((retried.outcome as { id: string }).id).not.toBe(id);
  });

  it("claims a request once across concurrent runners and rejects malformed input without spawning", async () => {
    const { root, input } = await setup();
    const calls = join(temporary, "calls");
    const agent = successAgent(calls, root, 150);
    await runtime("send", "--root", root, "--input", input);
    await runtime("send", "--root", root, "--input", input);
    const args = [
      cli,
      "run",
      "--root",
      root,
      "--",
      process.execPath,
      "-e",
      agent,
    ];
    await Promise.all([
      exec(process.execPath, args),
      exec(process.execPath, args),
    ]);
    expect(await readFile(calls, "utf8")).toBe("1\n");
    const afterConcurrent = (await runtime("list", "--root", root))
      .outcome as Array<{ state: string }>;
    expect(afterConcurrent.map((entry) => entry.state)).toEqual(
      expect.arrayContaining(["completed", "pending"]),
    );
    await runtime("run", "--root", root, "--", process.execPath, "-e", agent);

    const invalidId = "not-a-uuid";
    const invalid = join(root, "requests", "pending", invalidId);
    await mkdir(invalid);
    await writeFile(join(invalid, "request.json"), "{}\n");
    const noSpawn = `require("node:fs").appendFileSync(${JSON.stringify(calls)}, "bad\\n")`;
    expect(
      await runtime(
        "run",
        "--root",
        root,
        "--",
        process.execPath,
        "-e",
        noSpawn,
      ),
    ).toMatchObject({
      outcome: {
        processed: [
          { id: invalidId, status: "failed", code: "request.invalid-version" },
        ],
      },
    });
    expect(await readFile(calls, "utf8")).toBe("1\n1\n");
  });
});
