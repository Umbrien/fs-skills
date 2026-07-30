# @fs-skills/t

The shape dialect for skill workflows: a small, closed vocabulary for describing
the shape of files a skill reads and writes. One package owns the dialect in
both directions — the compiler serializes it into `workflow.lock.json`, the
protocol reader interprets it back — so the writing side and the reading side
can never disagree on what a shape means.

Zero runtime dependencies. No filesystem, no I/O. Runs in Node and the browser.

Three views of the same dialect:

1. **Descriptors** — `t.string()`, `t.number()`, `t.timestamp()`, `t.enum()`,
   `t.array()`, `t.union()`, `t.object()`, with `.optional()` on any of them.
   Plain serializable objects; the TypeScript types carry the ergonomics.
2. **Serialization** — descriptor ⇄ the JSON-Schema-ish dialect stored in lock
   files (`serialize` / `deserialize`, plus `serializeShape` / `deserializeShape`).
3. **Validation** — `validate(spec, value)` checks real data against a spec.
4. **Safe lock parsing** — `parseSchemaNode(value)` validates untrusted
   serialized schema nodes before deserialization; `{ simple: true }` restricts
   them to string, number, recursive array/object descriptors.

`t` is zod-*like*, not zod: the vocabulary is closed and every descriptor is a
plain object, so everything you can express is guaranteed to compile to JSON.

## Use case 1: author a file shape (write time)

Describe a file's shape in `workflow.ts`. Fields are required by default;
`.optional()` opts out. `Infer` gives you the matching TypeScript type for free.

```ts
import { t, type InferShape } from '@fs-skills/t';

const deliveryRow = {
  timestamp: t.timestamp(),
  destination: t.union(t.string(), t.object()),
  status: t.enum('sent', 'failed'),
  error: t.string().optional(),
};

type DeliveryRow = InferShape<typeof deliveryRow>;
// { timestamp: string; destination: string | object;
//   status: 'sent' | 'failed'; error?: string }
```

## Use case 2: serialize to the lock dialect (compile time)

The compiler walks authored shapes and emits them into `workflow.lock.json`.
Readers go the other way with `deserialize`; the round-trip is semantically
lossless.

```ts
import { serialize, deserialize } from '@fs-skills/t';

serialize(deliveryRow);
// {
//   "required": ["timestamp", "destination", "status"],
//   "properties": {
//     "timestamp":   { "type": "string", "format": "timestamp" },
//     "destination": { "type": ["string", "object"] },
//     "status":      { "type": "string", "enum": ["sent", "failed"] },
//     "error":       { "type": "string" }
//   }
// }

deserialize(serialize(deliveryRow)); // ≡ deliveryRow
```

Optionality lives in the shape's `required` list, so a bare optional descriptor
outside any shape does not carry the flag through `serialize` — inside shapes
(the only place it matters) it round-trips exactly.

## Use case 3: validate data on read (read time)

The protocol reader validates file contents against the spec from the lock —
the "artifact beats label" rule. Errors carry a path into the value and a
human-readable message.

```ts
import { validate } from '@fs-skills/t';

validate(deliveryRow, {
  timestamp: 'nope',
  destination: 'tg:@channel',
  status: 'sent',
});
// {
//   valid: false,
//   errors: [{ path: 'timestamp', message: 'invalid timestamp: "nope"' }]
// }
```

Validation is passthrough-lenient for objects: unknown extra keys are allowed,
only declared fields and required presence are enforced (validate-on-read
policy — see the format design doc).

## Development

```bash
npm test           # vitest
npm run typecheck  # tsc --noEmit
```
