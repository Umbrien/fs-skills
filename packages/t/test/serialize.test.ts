/**
 * Exhaustive unit tests for serialize / deserialize.
 *
 * Covers, per the format doc (docs/skill-state-format.md, "Compiled output:
 * workflow.lock.json"):
 *   - every descriptor kind -> exact lock-dialect JSON,
 *   - shape serialization (required list omits optional fields),
 *   - the round-trip law: deserialize(serialize(d)) is semantically equal to d,
 *   - rejection of malformed lock JSON with clear errors.
 */

import { describe, it, expect } from 'vitest';
import {
  serialize,
  serializeShape,
  deserialize,
  deserializeShape,
  type SchemaNode,
} from '../src/serialize.js';
import { t, type AnyDescriptor, type Shape } from '../src/descriptors.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Canonical form used to test the round-trip law without tripping over the
 * `.optional()` method attached by factories (functions vanish under JSON /
 * are ignored by every walker). Serialization is the canonical shape, so
 * `serialize(deserialize(serialize(d)))` deep-equal to `serialize(d)` proves
 * `deserialize(serialize(d))` is semantically equal to `d`.
 */
function roundTrips(input: AnyDescriptor | Shape): void {
  const once = serialize(input);
  const twice = serialize(deserialize(once) as AnyDescriptor | Shape);
  expect(twice).toEqual(once);
}

// ---------------------------------------------------------------------------
// serialize — scalar descriptors
// ---------------------------------------------------------------------------

describe('serialize: scalar descriptors', () => {
  it('string -> {type:"string"}', () => {
    expect(serialize(t.string())).toEqual({ type: 'string' });
  });

  it('number -> {type:"number"}', () => {
    expect(serialize(t.number())).toEqual({ type: 'number' });
  });

  it('timestamp -> {type:"string", format:"timestamp"}', () => {
    expect(serialize(t.timestamp())).toEqual({
      type: 'string',
      format: 'timestamp',
    });
  });

  it('timestamp carries the format token exactly (byte-for-byte)', () => {
    // Doc: createdAt / scrapedAt / updatedAt all serialize to this exact node.
    expect(JSON.stringify(serialize(t.timestamp()))).toBe(
      '{"type":"string","format":"timestamp"}',
    );
  });

  it('timestamp is distinguishable from plain string', () => {
    expect(serialize(t.timestamp())).not.toEqual(serialize(t.string()));
  });
});

// ---------------------------------------------------------------------------
// serialize — enum
// ---------------------------------------------------------------------------

describe('serialize: enum', () => {
  it('enum -> {type:"string", enum:[...]} preserving value order', () => {
    // Doc: status: t.enum('sent','failed')
    expect(serialize(t.enum('sent', 'failed'))).toEqual({
      type: 'string',
      enum: ['sent', 'failed'],
    });
  });

  it('single-value enum serializes its one value', () => {
    expect(serialize(t.enum('only'))).toEqual({
      type: 'string',
      enum: ['only'],
    });
  });

  it('enum values array is copied, not aliased to the descriptor', () => {
    const d = t.enum('a', 'b');
    const node = serialize(d);
    node.enum!.push('c');
    // Mutating the serialized output must not corrupt the descriptor.
    expect(d.values).toEqual(['a', 'b']);
  });
});

// ---------------------------------------------------------------------------
// serialize — array
// ---------------------------------------------------------------------------

describe('serialize: array', () => {
  it('array of scalar -> {type:"array", items:{...}}', () => {
    expect(serialize(t.array(t.string()))).toEqual({
      type: 'array',
      items: { type: 'string' },
    });
  });

  it('array of timestamp preserves the item format token', () => {
    expect(serialize(t.array(t.timestamp()))).toEqual({
      type: 'array',
      items: { type: 'string', format: 'timestamp' },
    });
  });

  it('array of passthrough object -> items has passthrough:true (doc: messages)', () => {
    expect(serialize(t.array(t.object()))).toEqual({
      type: 'array',
      items: { type: 'object', passthrough: true },
    });
  });

  it('array of union -> items is a type-token array (doc: destinations)', () => {
    expect(serialize(t.array(t.union(t.string(), t.object())))).toEqual({
      type: 'array',
      items: { type: ['string', 'object'] },
    });
  });

  it('nested array of array', () => {
    expect(serialize(t.array(t.array(t.number())))).toEqual({
      type: 'array',
      items: { type: 'array', items: { type: 'number' } },
    });
  });
});

// ---------------------------------------------------------------------------
// serialize — union
// ---------------------------------------------------------------------------

describe('serialize: union', () => {
  it('string|object -> {type:["string","object"]} (doc: destination)', () => {
    expect(serialize(t.union(t.string(), t.object()))).toEqual({
      type: ['string', 'object'],
    });
  });

  it('number|string collapses to its type tokens in member order', () => {
    expect(serialize(t.union(t.number(), t.string()))).toEqual({
      type: ['number', 'string'],
    });
  });

  it('duplicate type tokens are deduped', () => {
    // string and timestamp both project to the "string" token.
    expect(serialize(t.union(t.string(), t.timestamp()))).toEqual({
      type: ['string'],
    });
  });

  it('enum members collapse to the bare "string" token (detail is dropped)', () => {
    // The dialect has no place for per-member enum/format on a union.
    expect(serialize(t.union(t.enum('a', 'b'), t.number()))).toEqual({
      type: ['string', 'number'],
    });
  });
});

// ---------------------------------------------------------------------------
// serialize — object
// ---------------------------------------------------------------------------

describe('serialize: object', () => {
  it('object() with no shape -> {type:"object", passthrough:true}', () => {
    expect(serialize(t.object())).toEqual({
      type: 'object',
      passthrough: true,
    });
  });

  it('passthrough object is byte-for-byte the doc node', () => {
    expect(JSON.stringify(serialize(t.object()))).toBe(
      '{"type":"object","passthrough":true}',
    );
  });

  it('object(shape) -> {type:"object", required, properties}', () => {
    expect(serialize(t.object({ a: t.string(), b: t.number() }))).toEqual({
      type: 'object',
      required: ['a', 'b'],
      properties: { a: { type: 'string' }, b: { type: 'number' } },
    });
  });

  it('object(shape) with an optional field omits it from required', () => {
    expect(
      serialize(t.object({ a: t.string(), b: t.string().optional() })),
    ).toEqual({
      type: 'object',
      properties: { a: { type: 'string' }, b: { type: 'string' } },
      required: ['a'],
    });
  });

  it('object(shape) where every field is optional omits required entirely', () => {
    const node = serialize(t.object({ a: t.string().optional() }));
    expect('required' in node).toBe(false);
    expect(node).toEqual({
      type: 'object',
      properties: { a: { type: 'string' } },
    });
  });

  it('empty object shape -> properties present, required absent', () => {
    const node = serialize(t.object({}));
    expect(node).toEqual({ type: 'object', properties: {} });
    expect('required' in node).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// serializeShape
// ---------------------------------------------------------------------------

describe('serializeShape', () => {
  it('required list preserves declaration order and lists all required keys', () => {
    const node = serializeShape({
      one: t.string(),
      two: t.number(),
      three: t.timestamp(),
    });
    expect(node.required).toEqual(['one', 'two', 'three']);
  });

  it('omits required when the shape is empty', () => {
    const node = serializeShape({});
    expect(node).toEqual({ properties: {} });
    expect('required' in node).toBe(false);
  });

  it('mixes required and optional correctly', () => {
    const node = serializeShape({
      req: t.string(),
      opt: t.number().optional(),
    });
    expect(node.required).toEqual(['req']);
    expect(node.properties).toEqual({
      req: { type: 'string' },
      opt: { type: 'number' },
    });
  });

  it('serialize() dispatches a shape to serializeShape (no type token)', () => {
    const shape = { a: t.string() };
    expect(serialize(shape)).toEqual(serializeShape(shape));
    expect('type' in serialize(shape)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Exact lock output for the doc's tg-summarizer shapes
// ---------------------------------------------------------------------------

describe('exact lock output matches the format doc (tg-summarizer)', () => {
  it("task.md frontmatter shape", () => {
    const frontmatter = {
      chatName: t.string(),
      chatId: t.string(),
      personality: t.string(),
      messageCount: t.number(),
      createdAt: t.timestamp(),
      destinations: t.array(t.union(t.string(), t.object())),
    };
    expect(serializeShape(frontmatter)).toEqual({
      required: [
        'chatName',
        'chatId',
        'personality',
        'messageCount',
        'createdAt',
        'destinations',
      ],
      properties: {
        chatName: { type: 'string' },
        chatId: { type: 'string' },
        personality: { type: 'string' },
        messageCount: { type: 'number' },
        createdAt: { type: 'string', format: 'timestamp' },
        destinations: { type: 'array', items: { type: ['string', 'object'] } },
      },
    });
  });

  it('chat-data.json shape', () => {
    const shape = {
      chatName: t.string(),
      chatId: t.string(),
      messageCount: t.number(),
      scrapedAt: t.timestamp(),
      source: t.string(),
      messages: t.array(t.object()),
    };
    expect(serializeShape(shape)).toEqual({
      required: [
        'chatName',
        'chatId',
        'messageCount',
        'scrapedAt',
        'source',
        'messages',
      ],
      properties: {
        chatName: { type: 'string' },
        chatId: { type: 'string' },
        messageCount: { type: 'number' },
        scrapedAt: { type: 'string', format: 'timestamp' },
        source: { type: 'string' },
        messages: { type: 'array', items: { type: 'object', passthrough: true } },
      },
    });
  });

  it('delivery.ndjson row shape (optional error omitted from required)', () => {
    const row = {
      timestamp: t.timestamp(),
      destination: t.union(t.string(), t.object()),
      status: t.enum('sent', 'failed'),
      error: t.string().optional(),
    };
    expect(serializeShape(row)).toEqual({
      required: ['timestamp', 'destination', 'status'],
      properties: {
        timestamp: { type: 'string', format: 'timestamp' },
        destination: { type: ['string', 'object'] },
        status: { type: 'string', enum: ['sent', 'failed'] },
        error: { type: 'string' },
      },
    });
  });

  it('chat-id-cache.ndjson row shape', () => {
    const row = {
      name: t.string(),
      id: t.string(),
      updatedAt: t.timestamp(),
    };
    expect(serializeShape(row)).toEqual({
      required: ['name', 'id', 'updatedAt'],
      properties: {
        name: { type: 'string' },
        id: { type: 'string' },
        updatedAt: { type: 'string', format: 'timestamp' },
      },
    });
  });

  it('config settings shape (all optional -> no required list)', () => {
    const shape = { defaultPersonality: t.string().optional() };
    expect(serializeShape(shape)).toEqual({
      properties: { defaultPersonality: { type: 'string' } },
    });
  });
});

// ---------------------------------------------------------------------------
// deserialize — every kind back to descriptor form
// ---------------------------------------------------------------------------

describe('deserialize: descriptors', () => {
  it('{type:"string"} -> string descriptor', () => {
    expect(deserialize({ type: 'string' })).toEqual({ kind: 'string' });
  });

  it('{type:"number"} -> number descriptor', () => {
    expect(deserialize({ type: 'number' })).toEqual({ kind: 'number' });
  });

  it('{type:"string", format:"timestamp"} -> timestamp descriptor', () => {
    expect(deserialize({ type: 'string', format: 'timestamp' })).toEqual({
      kind: 'timestamp',
    });
  });

  it('{type:"string", enum:[...]} -> enum descriptor (enum wins over format)', () => {
    expect(deserialize({ type: 'string', enum: ['a', 'b'] })).toEqual({
      kind: 'enum',
      values: ['a', 'b'],
    });
  });

  it('{type:"array", items} -> array descriptor', () => {
    expect(deserialize({ type: 'array', items: { type: 'number' } })).toEqual({
      kind: 'array',
      item: { kind: 'number' },
    });
  });

  it('{type:["string","object"]} -> union descriptor', () => {
    expect(deserialize({ type: ['string', 'object'] })).toEqual({
      kind: 'union',
      members: [{ kind: 'string' }, { kind: 'object' }],
    });
  });

  it('{type:"object", passthrough:true} -> passthrough object descriptor', () => {
    expect(deserialize({ type: 'object', passthrough: true })).toEqual({
      kind: 'object',
    });
  });

  it('{type:"object", properties} -> object descriptor with shape', () => {
    expect(
      deserialize({
        type: 'object',
        required: ['a'],
        properties: { a: { type: 'string' } },
      }),
    ).toEqual({ kind: 'object', shape: { a: { kind: 'string' } } });
  });

  it('a bare shape node (properties, no type) -> shape record', () => {
    expect(
      deserialize({
        required: ['a'],
        properties: { a: { type: 'string' }, b: { type: 'number' } },
      }),
    ).toEqual({ a: { kind: 'string' }, b: { kind: 'number', optional: true } });
  });

  it('deserializeShape marks non-required fields optional', () => {
    const shape = deserializeShape({
      required: ['req'],
      properties: { req: { type: 'string' }, opt: { type: 'number' } },
    });
    expect(shape).toEqual({
      req: { kind: 'string' },
      opt: { kind: 'number', optional: true },
    });
  });

  it('deserializeShape with no required list marks every field optional', () => {
    const shape = deserializeShape({
      properties: { a: { type: 'string' } },
    });
    expect(shape).toEqual({ a: { kind: 'string', optional: true } });
  });
});

// ---------------------------------------------------------------------------
// Round-trip law: deserialize(serialize(d)) semantically equals d
// ---------------------------------------------------------------------------

describe('round-trip law (canonical form is stable)', () => {
  it('string', () => roundTrips(t.string()));
  it('number', () => roundTrips(t.number()));
  it('timestamp', () => roundTrips(t.timestamp()));
  it('enum', () => roundTrips(t.enum('sent', 'failed')));
  it('array of scalar', () => roundTrips(t.array(t.number())));
  it('array of timestamp', () => roundTrips(t.array(t.timestamp())));
  it('array of passthrough object', () => roundTrips(t.array(t.object())));
  it('union string|object', () => roundTrips(t.union(t.string(), t.object())));
  it('union number|string', () => roundTrips(t.union(t.number(), t.string())));
  it('passthrough object', () => roundTrips(t.object()));
  it('object with shape', () =>
    roundTrips(t.object({ a: t.string(), b: t.number().optional() })));
  it('nested array of union', () =>
    roundTrips(t.array(t.union(t.string(), t.object()))));

  it('shape with mixed required/optional (optionality survives inside a shape)', () => {
    const shape: Shape = {
      req: t.string(),
      opt: t.number().optional(),
      ts: t.timestamp(),
    };
    const restored = deserialize(serialize(shape));
    expect(restored).toEqual({
      req: { kind: 'string' },
      opt: { kind: 'number', optional: true },
      ts: { kind: 'timestamp' },
    });
    // And it is a fixed point of the canonical form.
    roundTrips(shape);
  });

  it('full delivery row round-trips to the same canonical node', () => {
    const row: Shape = {
      timestamp: t.timestamp(),
      destination: t.union(t.string(), t.object()),
      status: t.enum('sent', 'failed'),
      error: t.string().optional(),
    };
    roundTrips(row);
  });

  it('deserialize then serialize twice is stable (idempotent canonical form)', () => {
    const node = serialize(
      t.object({ a: t.string(), b: t.array(t.enum('x', 'y')) }),
    );
    const a = serialize(deserialize(node) as AnyDescriptor);
    const b = serialize(deserialize(a) as AnyDescriptor);
    expect(b).toEqual(a);
  });
});

// ---------------------------------------------------------------------------
// Documented lossy edges (not violations — the doc / implementor note these)
// ---------------------------------------------------------------------------

describe('documented lossy edges', () => {
  it('a BARE optional descriptor loses its optional flag (no enclosing shape)', () => {
    // serialize.ts note: optionality is only representable inside a shape.
    expect(serialize(t.string().optional())).toEqual({ type: 'string' });
    expect(deserialize(serialize(t.string().optional()))).toEqual({
      kind: 'string',
    });
  });

  it('array with no items deserializes item to a passthrough object', () => {
    expect(deserialize({ type: 'array' })).toEqual({
      kind: 'array',
      item: { kind: 'object' },
    });
  });

  it('empty node {} deserializes to a passthrough object descriptor', () => {
    expect(deserialize({})).toEqual({ kind: 'object' });
  });

  it('{properties:{}} deserializes to an empty shape', () => {
    expect(deserialize({ properties: {} })).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// Malformed lock JSON — MUST be rejected with clear errors
//
// serialize/deserialize own the responsibility of rejecting malformed lock
// JSON. deserialize rejects null/non-objects, unknown scalar type tokens,
// unknown union-member tokens, and non-array enum with clear messages.
// ---------------------------------------------------------------------------

describe('malformed lock JSON is rejected with clear errors', () => {
  it('rejects null', () => {
    // deserialize must reject malformed lock JSON clearly.
    expect(() => deserialize(null as unknown as SchemaNode)).toThrow(
      /invalid|malformed|expected|object/i,
    );
  });

  it('rejects a non-object (number)', () => {
    // deserialize must reject malformed lock JSON clearly.
    expect(() => deserialize(42 as unknown as SchemaNode)).toThrow(
      /invalid|malformed|expected|object/i,
    );
  });

  it('rejects a non-object (string)', () => {
    // deserialize must reject malformed lock JSON clearly.
    expect(() => deserialize('nope' as unknown as SchemaNode)).toThrow(
      /invalid|malformed|expected|object/i,
    );
  });

  it('rejects an unknown scalar type token', () => {
    // an unrecognized `type` token is malformed, not coerced to "string".
    expect(() =>
      deserialize({ type: 'banana' } as unknown as SchemaNode),
    ).toThrow(/invalid|malformed|unknown|type/i);
  });

  it('rejects an unknown token inside a union type array', () => {
    // a bad union member token is malformed, not coerced to "string".
    expect(() =>
      deserialize({ type: ['string', 'banana'] } as unknown as SchemaNode),
    ).toThrow(/invalid|malformed|unknown|type/i);
  });

  it('rejects an enum whose values are not an array', () => {
    // enum:"x" is malformed (a non-array enum must be rejected).
    expect(() =>
      deserialize({
        type: 'string',
        enum: 'sent' as unknown as string[],
      } as SchemaNode),
    ).toThrow(/invalid|malformed|enum|array/i);
  });
});
