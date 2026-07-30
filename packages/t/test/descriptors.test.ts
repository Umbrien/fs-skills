/**
 * Exhaustive unit tests for the `t` descriptor layer.
 *
 * Scope: descriptor constructors only (every `t.*` factory, `.optional()`,
 * nesting, JSON-serializability, and referential/structural sanity).
 * Serialization and validation are covered by sibling test files.
 *
 * Where the source and the design docs disagree, the test is written to the
 * DOCS and left failing with a `// spec:` comment for a later fixer.
 * Doc references point at docs/skill-state-format.md.
 */

import { describe, it, expect } from 'vitest';
import { t, isDescriptor } from '../src/index.js';
import type { AnyDescriptor, Shape } from '../src/index.js';

// A tiny structural clone that mirrors what JSON.stringify keeps: it drops
// function-valued properties (like the chainable `.optional()` method).
const jsonClone = <T>(x: T): unknown => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------------------
// Scalar factories: string / number / timestamp
// ---------------------------------------------------------------------------

describe('scalar factories', () => {
  it('t.string() has kind "string"', () => {
    expect(t.string().kind).toBe('string');
  });

  it('t.number() has kind "number"', () => {
    expect(t.number().kind).toBe('number');
  });

  it('t.timestamp() has kind "timestamp"', () => {
    expect(t.timestamp().kind).toBe('timestamp');
  });

  it('scalars carry no `optional` data field by default (required by default)', () => {
    // `optional` exists only as the chainable METHOD, never as a boolean data
    // field, until `.optional()` is called.
    expect((t.string() as { optional?: unknown }).optional).toBeTypeOf('function');
    expect((t.number() as { optional?: unknown }).optional).toBeTypeOf('function');
    expect((t.timestamp() as { optional?: unknown }).optional).toBeTypeOf('function');
  });

  it('scalars serialize (JSON) to just their kind — no method survives', () => {
    expect(jsonClone(t.string())).toEqual({ kind: 'string' });
    expect(jsonClone(t.number())).toEqual({ kind: 'number' });
    expect(jsonClone(t.timestamp())).toEqual({ kind: 'timestamp' });
  });

  it('each call returns a fresh, independent object', () => {
    const a = t.string();
    const b = t.string();
    expect(a).not.toBe(b);
    expect(jsonClone(a)).toEqual(jsonClone(b));
  });
});

// ---------------------------------------------------------------------------
// t.enum
// ---------------------------------------------------------------------------

describe('t.enum', () => {
  it('has kind "enum" and captures values in order', () => {
    const e = t.enum('sent', 'failed');
    expect(e.kind).toBe('enum');
    expect(e.values).toEqual(['sent', 'failed']);
  });

  it('preserves declaration order exactly', () => {
    expect(t.enum('c', 'a', 'b').values).toEqual(['c', 'a', 'b']);
  });

  it('supports a single value', () => {
    const e = t.enum('only');
    expect(e.kind).toBe('enum');
    expect(e.values).toEqual(['only']);
  });

  it('supports many values', () => {
    const vals = ['a', 'b', 'c', 'd', 'e', 'f'] as const;
    expect(t.enum(...vals).values).toEqual([...vals]);
  });

  it('does not keep duplicates deduped (values captured verbatim)', () => {
    // The factory captures values verbatim; dedup (if any) is a serialize-layer
    // concern, not the descriptor's.
    expect(t.enum('x', 'x', 'y').values).toEqual(['x', 'x', 'y']);
  });

  it('owns its own values array (a fresh copy, not aliasing caller args)', () => {
    const e = t.enum('a', 'b');
    // Mutating the returned array must not be observable across calls.
    const other = t.enum('a', 'b');
    (e.values as string[]).push('c');
    expect(other.values).toEqual(['a', 'b']);
  });

  it('serializes (JSON) to kind + values only', () => {
    expect(jsonClone(t.enum('sent', 'failed'))).toEqual({
      kind: 'enum',
      values: ['sent', 'failed'],
    });
  });
});

// ---------------------------------------------------------------------------
// t.array
// ---------------------------------------------------------------------------

describe('t.array', () => {
  it('has kind "array" and stores the item descriptor', () => {
    const a = t.array(t.string());
    expect(a.kind).toBe('array');
    expect(a.item.kind).toBe('string');
  });

  it('stores the item descriptor by reference (no copy)', () => {
    const item = t.number();
    const a = t.array(item);
    expect(a.item).toBe(item);
  });

  it('array of enum', () => {
    const a = t.array(t.enum('a', 'b'));
    expect(a.item.kind).toBe('enum');
    expect((a.item as { values: string[] }).values).toEqual(['a', 'b']);
  });

  it('array of object (passthrough) — matches the docs `messages` field', () => {
    // spec: docs §Example `messages: t.array(t.object())`
    const a = t.array(t.object());
    expect(a.kind).toBe('array');
    expect(a.item.kind).toBe('object');
    expect((a.item as { shape?: unknown }).shape).toBeUndefined();
  });

  it('serializes (JSON) with a nested item node', () => {
    expect(jsonClone(t.array(t.string()))).toEqual({
      kind: 'array',
      item: { kind: 'string' },
    });
  });
});

// ---------------------------------------------------------------------------
// t.union
// ---------------------------------------------------------------------------

describe('t.union', () => {
  it('has kind "union" and stores its members in order', () => {
    const u = t.union(t.string(), t.object());
    expect(u.kind).toBe('union');
    expect(u.members).toHaveLength(2);
    expect(u.members[0]!.kind).toBe('string');
    expect(u.members[1]!.kind).toBe('object');
  });

  it('stores members by reference', () => {
    const m0 = t.string();
    const m1 = t.number();
    const u = t.union(m0, m1);
    expect(u.members[0]).toBe(m0);
    expect(u.members[1]).toBe(m1);
  });

  it('supports a single member', () => {
    const u = t.union(t.string());
    expect(u.members).toHaveLength(1);
    expect(u.members[0]!.kind).toBe('string');
  });

  it('supports three-plus members', () => {
    const u = t.union(t.string(), t.number(), t.timestamp());
    expect(u.members.map((m) => m.kind)).toEqual(['string', 'number', 'timestamp']);
  });

  it('serializes (JSON) with a nested members array — string|object', () => {
    // spec: docs §Example `destination: t.union(t.string(), t.object())`
    expect(jsonClone(t.union(t.string(), t.object()))).toEqual({
      kind: 'union',
      members: [{ kind: 'string' }, { kind: 'object' }],
    });
  });
});

// ---------------------------------------------------------------------------
// t.object
// ---------------------------------------------------------------------------

describe('t.object', () => {
  it('with no args is a passthrough object (kind "object", no shape)', () => {
    const o = t.object();
    expect(o.kind).toBe('object');
    expect((o as { shape?: unknown }).shape).toBeUndefined();
  });

  it('with a shape stores the shape by reference', () => {
    const shape = { name: t.string(), count: t.number() };
    const o = t.object(shape);
    expect(o.kind).toBe('object');
    expect(o.shape).toBe(shape);
  });

  it('shape fields keep their descriptor kinds', () => {
    const o = t.object({ a: t.string(), b: t.enum('x', 'y'), c: t.array(t.number()) });
    const shape = o.shape as Record<string, AnyDescriptor>;
    expect(shape.a!.kind).toBe('string');
    expect(shape.b!.kind).toBe('enum');
    expect(shape.c!.kind).toBe('array');
  });

  it('passthrough serializes (JSON) to just { kind: "object" }', () => {
    expect(jsonClone(t.object())).toEqual({ kind: 'object' });
  });

  it('shaped object serializes (JSON) with a nested shape', () => {
    expect(jsonClone(t.object({ name: t.string() }))).toEqual({
      kind: 'object',
      shape: { name: { kind: 'string' } },
    });
  });
});

// ---------------------------------------------------------------------------
// .optional()
// ---------------------------------------------------------------------------

describe('.optional()', () => {
  it('adds optional:true on every scalar factory', () => {
    expect(t.string().optional().optional).toBe(true);
    expect(t.number().optional().optional).toBe(true);
    expect(t.timestamp().optional().optional).toBe(true);
  });

  it('adds optional:true on enum, array, union, object', () => {
    expect(t.enum('a').optional().optional).toBe(true);
    expect(t.array(t.string()).optional().optional).toBe(true);
    expect(t.union(t.string(), t.number()).optional().optional).toBe(true);
    expect(t.object().optional().optional).toBe(true);
    expect(t.object({ a: t.string() }).optional().optional).toBe(true);
  });

  it('does not mutate the original descriptor', () => {
    const base = t.string();
    const opt = base.optional();
    expect(opt).not.toBe(base);
    // base still has the METHOD, not a boolean flag
    expect((base as { optional: unknown }).optional).toBeTypeOf('function');
    expect((opt as { optional: unknown }).optional).toBe(true);
  });

  it('preserves the descriptor payload (enum values survive)', () => {
    const opt = t.enum('sent', 'failed').optional();
    expect(opt.kind).toBe('enum');
    expect(opt.values).toEqual(['sent', 'failed']);
    expect(opt.optional).toBe(true);
  });

  it('preserves nested payload (array item survives)', () => {
    const opt = t.array(t.number()).optional();
    expect(opt.kind).toBe('array');
    expect(opt.item.kind).toBe('number');
    expect(opt.optional).toBe(true);
  });

  it('preserves object shape', () => {
    const shape = { a: t.string() };
    const opt = t.object(shape).optional();
    expect(opt.kind).toBe('object');
    expect(opt.shape).toBe(shape);
    expect(opt.optional).toBe(true);
  });

  it('optional descriptors serialize (JSON) with optional:true and drop the method', () => {
    expect(jsonClone(t.string().optional())).toEqual({ kind: 'string', optional: true });
    expect(jsonClone(t.enum('sent', 'failed').optional())).toEqual({
      kind: 'enum',
      values: ['sent', 'failed'],
      optional: true,
    });
  });

  it('matches the docs `error: t.string().optional()` field descriptor', () => {
    // spec: docs §Example delivery row `error: t.string().optional()`
    const errField = t.string().optional();
    expect(errField.kind).toBe('string');
    expect(errField.optional).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Nesting
// ---------------------------------------------------------------------------

describe('nesting', () => {
  it('array of union (of string | object) — the docs `destinations` field', () => {
    // spec: docs §Example `destinations: t.array(t.union(t.string(), t.object()))`
    const d = t.array(t.union(t.string(), t.object()));
    expect(d.kind).toBe('array');
    expect(d.item.kind).toBe('union');
    const members = (d.item as { members: AnyDescriptor[] }).members;
    expect(members.map((m) => m.kind)).toEqual(['string', 'object']);
  });

  it('union of objects', () => {
    const u = t.union(t.object({ a: t.string() }), t.object());
    expect(u.members[0]!.kind).toBe('object');
    expect((u.members[0] as { shape?: unknown }).shape).toBeDefined();
    expect((u.members[1] as { shape?: unknown }).shape).toBeUndefined();
  });

  it('object shape containing an array of enum', () => {
    const o = t.object({
      tags: t.array(t.enum('red', 'green', 'blue')),
      title: t.string(),
    });
    const shape = o.shape as Record<string, AnyDescriptor>;
    expect(shape.tags!.kind).toBe('array');
    const item = (shape.tags as { item: AnyDescriptor }).item;
    expect(item.kind).toBe('enum');
    expect((item as { values: string[] }).values).toEqual(['red', 'green', 'blue']);
  });

  it('deeply nested: object -> array -> object -> field, JSON-serializes fully', () => {
    const d = t.object({
      rows: t.array(
        t.object({
          when: t.timestamp(),
          amount: t.number(),
          kind: t.enum('debit', 'credit'),
          memo: t.string().optional(),
        }),
      ),
    });
    expect(jsonClone(d)).toEqual({
      kind: 'object',
      shape: {
        rows: {
          kind: 'array',
          item: {
            kind: 'object',
            shape: {
              when: { kind: 'timestamp' },
              amount: { kind: 'number' },
              kind: { kind: 'enum', values: ['debit', 'credit'] },
              memo: { kind: 'string', optional: true },
            },
          },
        },
      },
    });
  });

  it('mixed optional and required fields inside a shape', () => {
    const o = t.object({
      required1: t.string(),
      optional1: t.number().optional(),
      required2: t.timestamp(),
    });
    const shape = o.shape as Record<string, AnyDescriptor>;
    expect((shape.required1 as { optional?: unknown }).optional).toBeTypeOf('function');
    expect((shape.optional1 as { optional?: unknown }).optional).toBe(true);
    expect((shape.required2 as { optional?: unknown }).optional).toBeTypeOf('function');
  });
});

// ---------------------------------------------------------------------------
// JSON-serializability (whole-descriptor round trip through JSON)
// ---------------------------------------------------------------------------

describe('descriptors are plain JSON-serializable objects', () => {
  it('stringify never throws for any factory', () => {
    const all: AnyDescriptor[] = [
      t.string(),
      t.number(),
      t.timestamp(),
      t.enum('a', 'b'),
      t.array(t.string()),
      t.union(t.string(), t.object()),
      t.object(),
      t.object({ a: t.string() }),
    ];
    for (const d of all) {
      expect(() => JSON.stringify(d)).not.toThrow();
    }
  });

  it('the chainable .optional() method is dropped by JSON.stringify', () => {
    const parsed = jsonClone(t.string()) as Record<string, unknown>;
    expect('optional' in parsed).toBe(false);
    expect(Object.keys(parsed)).toEqual(['kind']);
  });

  it('a parsed descriptor contains only plain data (no functions anywhere)', () => {
    const parsed = jsonClone(
      t.object({ items: t.array(t.union(t.string(), t.number())) }),
    );
    const hasFn = (v: unknown): boolean => {
      if (typeof v === 'function') return true;
      if (Array.isArray(v)) return v.some(hasFn);
      if (v && typeof v === 'object') return Object.values(v).some(hasFn);
      return false;
    };
    expect(hasFn(parsed)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// isDescriptor
// ---------------------------------------------------------------------------

describe('isDescriptor', () => {
  it('is true for every factory output', () => {
    expect(isDescriptor(t.string())).toBe(true);
    expect(isDescriptor(t.number())).toBe(true);
    expect(isDescriptor(t.timestamp())).toBe(true);
    expect(isDescriptor(t.enum('a'))).toBe(true);
    expect(isDescriptor(t.array(t.string()))).toBe(true);
    expect(isDescriptor(t.union(t.string()))).toBe(true);
    expect(isDescriptor(t.object())).toBe(true);
    expect(isDescriptor(t.object({ a: t.string() }))).toBe(true);
  });

  it('is true for an optional-ed descriptor', () => {
    expect(isDescriptor(t.string().optional())).toBe(true);
  });

  it('is false for a shape (record of descriptors)', () => {
    const shape: Shape = { a: t.string(), b: t.number() };
    expect(isDescriptor(shape)).toBe(false);
  });

  it('is false for an empty shape', () => {
    expect(isDescriptor({} as Shape)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Referential / structural sanity
// ---------------------------------------------------------------------------

describe('referential & structural sanity', () => {
  it('every descriptor exposes exactly one string `kind` discriminant', () => {
    const kinds = [
      t.string().kind,
      t.number().kind,
      t.timestamp().kind,
      t.enum('a').kind,
      t.array(t.string()).kind,
      t.union(t.string()).kind,
      t.object().kind,
    ];
    for (const k of kinds) expect(typeof k).toBe('string');
    expect(new Set(kinds)).toEqual(
      new Set(['string', 'number', 'timestamp', 'enum', 'array', 'union', 'object']),
    );
  });

  it('t.* is a closed vocabulary — exactly these seven factories', () => {
    expect(Object.keys(t).sort()).toEqual(
      ['array', 'enum', 'number', 'object', 'string', 'timestamp', 'union'].sort(),
    );
  });

  it('nested descriptors are held live (not deep-copied at construction)', () => {
    const inner = t.string();
    const wrapped = t.object({ x: t.array(inner) });
    const shape = wrapped.shape as Record<string, AnyDescriptor>;
    const arrItem = (shape.x as { item: AnyDescriptor }).item;
    expect(arrItem).toBe(inner);
  });

  it('the same descriptor instance can be shared across multiple parents', () => {
    const shared = t.number();
    const a = t.array(shared);
    const u = t.union(shared, t.string());
    expect(a.item).toBe(shared);
    expect(u.members[0]).toBe(shared);
  });
});
