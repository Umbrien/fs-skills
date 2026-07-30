/**
 * Exhaustive unit tests for `validate(spec, value)`.
 *
 * Behavior under test comes from src/validate.ts plus the design-doc policy in
 * docs/skill-state-format.md §6 ("validate on read", lenient/passthrough) and
 * docs/compiler-design.md (validate is a low-level primitive used at read time).
 *
 * Where a test is written to the DOCS against current src behavior it is marked
 * with `// spec: <doc reference>` and left failing for a later fixer.
 */

import { describe, it, expect } from 'vitest';
import { t, validate } from '../src/index.js';
import type { ValidationResult } from '../src/index.js';

/** Convenience: assert a result is fully valid with no errors. */
function expectValid(r: ValidationResult): void {
  expect(r.errors).toEqual([]);
  expect(r.valid).toBe(true);
}

/** Convenience: assert a result is invalid and carries at least one error. */
function expectInvalid(r: ValidationResult): void {
  expect(r.valid).toBe(false);
  expect(r.errors.length).toBeGreaterThan(0);
}

// ---------------------------------------------------------------------------
// string
// ---------------------------------------------------------------------------

describe('validate: string', () => {
  it('accepts a string', () => {
    expectValid(validate(t.string(), 'hello'));
  });

  it('accepts the empty string', () => {
    expectValid(validate(t.string(), ''));
  });

  it('rejects a number', () => {
    const r = validate(t.string(), 42);
    expectInvalid(r);
    expect(r.errors).toEqual([{ path: '', message: 'expected string, got number' }]);
  });

  it('rejects a boolean', () => {
    const r = validate(t.string(), true);
    expect(r.errors).toEqual([{ path: '', message: 'expected string, got boolean' }]);
  });

  it('rejects null (reported as null, not object)', () => {
    const r = validate(t.string(), null);
    expect(r.errors).toEqual([{ path: '', message: 'expected string, got null' }]);
  });

  it('rejects undefined', () => {
    const r = validate(t.string(), undefined);
    expect(r.errors).toEqual([{ path: '', message: 'expected string, got undefined' }]);
  });

  it('rejects an object', () => {
    const r = validate(t.string(), { a: 1 });
    expect(r.errors).toEqual([{ path: '', message: 'expected string, got object' }]);
  });

  it('rejects an array (reported as array, not object)', () => {
    const r = validate(t.string(), ['x']);
    expect(r.errors).toEqual([{ path: '', message: 'expected string, got array' }]);
  });
});

// ---------------------------------------------------------------------------
// number
// ---------------------------------------------------------------------------

describe('validate: number', () => {
  it('accepts a positive integer', () => {
    expectValid(validate(t.number(), 42));
  });

  it('accepts zero', () => {
    expectValid(validate(t.number(), 0));
  });

  it('accepts a negative float', () => {
    expectValid(validate(t.number(), -3.14));
  });

  it('accepts Infinity (typeof number, not NaN)', () => {
    expectValid(validate(t.number(), Infinity));
  });

  it('rejects NaN', () => {
    const r = validate(t.number(), NaN);
    expectInvalid(r);
    expect(r.errors).toEqual([{ path: '', message: 'expected number, got number' }]);
  });

  it('rejects a numeric string', () => {
    const r = validate(t.number(), '42');
    expect(r.errors).toEqual([{ path: '', message: 'expected number, got string' }]);
  });

  it('rejects a boolean', () => {
    expectInvalid(validate(t.number(), false));
  });

  it('rejects null', () => {
    expect(validate(t.number(), null).errors).toEqual([
      { path: '', message: 'expected number, got null' },
    ]);
  });

  it('rejects undefined', () => {
    expect(validate(t.number(), undefined).errors).toEqual([
      { path: '', message: 'expected number, got undefined' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// timestamp
// ---------------------------------------------------------------------------

describe('validate: timestamp', () => {
  it('accepts a full ISO 8601 UTC timestamp', () => {
    expectValid(validate(t.timestamp(), '2026-07-12T12:34:56Z'));
  });

  it('accepts a date-only string (Date.parse-able)', () => {
    expectValid(validate(t.timestamp(), '2026-07-12'));
  });

  it('rejects a non-parseable string', () => {
    const r = validate(t.timestamp(), 'not a date');
    expectInvalid(r);
    expect(r.errors).toEqual([
      { path: '', message: 'invalid timestamp: "not a date"' },
    ]);
  });

  it('rejects the empty string', () => {
    expectInvalid(validate(t.timestamp(), ''));
  });

  it('rejects a number (must be a string)', () => {
    const r = validate(t.timestamp(), 1_700_000_000_000);
    expect(r.errors).toEqual([
      { path: '', message: 'expected timestamp string, got number' },
    ]);
  });

  it('rejects a Date object (must be a string)', () => {
    const r = validate(t.timestamp(), new Date());
    expect(r.errors).toEqual([
      { path: '', message: 'expected timestamp string, got object' },
    ]);
  });

  it('rejects null', () => {
    expect(validate(t.timestamp(), null).errors).toEqual([
      { path: '', message: 'expected timestamp string, got null' },
    ]);
  });

  it('rejects undefined', () => {
    expect(validate(t.timestamp(), undefined).errors).toEqual([
      { path: '', message: 'expected timestamp string, got undefined' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// enum
// ---------------------------------------------------------------------------

describe('validate: enum', () => {
  const status = t.enum('sent', 'failed');

  it('accepts a declared member', () => {
    expectValid(validate(status, 'sent'));
    expectValid(validate(status, 'failed'));
  });

  it('rejects a non-member string with a message listing the members', () => {
    const r = validate(status, 'pending');
    expectInvalid(r);
    expect(r.errors).toEqual([
      { path: '', message: 'expected one of "sent", "failed"' },
    ]);
  });

  it('rejects a non-string value', () => {
    const r = validate(status, 1);
    expect(r.errors).toEqual([
      { path: '', message: 'expected one of "sent", "failed"' },
    ]);
  });

  it('rejects null and undefined', () => {
    expectInvalid(validate(status, null));
    expectInvalid(validate(status, undefined));
  });

  it('an empty enum rejects every value', () => {
    const empty = t.enum();
    const r = validate(empty, 'anything');
    expectInvalid(r);
    expect(r.errors).toEqual([{ path: '', message: 'expected one of ' }]);
  });
});

// ---------------------------------------------------------------------------
// array
// ---------------------------------------------------------------------------

describe('validate: array', () => {
  it('accepts an empty array', () => {
    expectValid(validate(t.array(t.string()), []));
  });

  it('accepts an array of valid items', () => {
    expectValid(validate(t.array(t.number()), [1, 2, 3]));
  });

  it('rejects a non-array (object)', () => {
    const r = validate(t.array(t.string()), { 0: 'a' });
    expectInvalid(r);
    expect(r.errors).toEqual([{ path: '', message: 'expected array, got object' }]);
  });

  it('rejects a non-array (string)', () => {
    expect(validate(t.array(t.string()), 'abc').errors).toEqual([
      { path: '', message: 'expected array, got string' },
    ]);
  });

  it('rejects null and undefined', () => {
    expect(validate(t.array(t.string()), null).errors).toEqual([
      { path: '', message: 'expected array, got null' },
    ]);
    expect(validate(t.array(t.string()), undefined).errors).toEqual([
      { path: '', message: 'expected array, got undefined' },
    ]);
  });

  it('reports a bad item with an indexed path', () => {
    const r = validate(t.array(t.string()), ['ok', 5]);
    expectInvalid(r);
    expect(r.errors).toEqual([
      { path: '[1]', message: 'expected string, got number' },
    ]);
  });

  it('collects errors for every bad item', () => {
    const r = validate(t.array(t.number()), [1, 'x', true, 4]);
    expect(r.errors).toEqual([
      { path: '[1]', message: 'expected number, got string' },
      { path: '[2]', message: 'expected number, got boolean' },
    ]);
  });

  it('validates arrays of objects with per-item field paths', () => {
    const spec = t.array(t.object({ id: t.string() }));
    const r = validate(spec, [{ id: 'a' }, { id: 9 }, {}]);
    expect(r.errors).toEqual([
      { path: '[1].id', message: 'expected string, got number' },
      { path: '[2].id', message: 'required field is missing' },
    ]);
  });

  it('validates nested arrays with compound index paths', () => {
    const spec = t.array(t.array(t.number()));
    const r = validate(spec, [[1, 2], [3, 'x']]);
    expect(r.errors).toEqual([
      { path: '[1][1]', message: 'expected number, got string' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// union
// ---------------------------------------------------------------------------

describe('validate: union', () => {
  const stringOrNumber = t.union(t.string(), t.number());

  it('accepts a value matching the first member', () => {
    expectValid(validate(stringOrNumber, 'hi'));
  });

  it('accepts a value matching a later member', () => {
    expectValid(validate(stringOrNumber, 42));
  });

  it('rejects a value matching no member with a single generic error', () => {
    const r = validate(stringOrNumber, true);
    expectInvalid(r);
    expect(r.errors).toEqual([
      { path: '', message: 'did not match any union member' },
    ]);
  });

  it('does not leak per-member errors when one member matches', () => {
    // string|object: an object matches the object member cleanly.
    const spec = t.union(t.string(), t.object());
    expectValid(validate(spec, { any: 'thing' }));
  });

  it('string|object rejects an array (object member excludes arrays)', () => {
    const spec = t.union(t.string(), t.object());
    const r = validate(spec, [1, 2]);
    expect(r.errors).toEqual([
      { path: '', message: 'did not match any union member' },
    ]);
  });

  it('reports union failure at the correct nested path (array of unions)', () => {
    const spec = t.array(t.union(t.string(), t.object()));
    const r = validate(spec, ['ok', 42]);
    expect(r.errors).toEqual([
      { path: '[1]', message: 'did not match any union member' },
    ]);
  });

  it('accepts both string and object members in a mixed array', () => {
    const spec = t.array(t.union(t.string(), t.object()));
    expectValid(validate(spec, ['a', { b: 1 }, 'c']));
  });
});

// ---------------------------------------------------------------------------
// object — passthrough (no shape)
// ---------------------------------------------------------------------------

describe('validate: object (passthrough)', () => {
  it('accepts an empty object', () => {
    expectValid(validate(t.object(), {}));
  });

  it('accepts an object with arbitrary keys', () => {
    expectValid(validate(t.object(), { anything: 1, goes: 'here', nested: { x: [] } }));
  });

  it('rejects null (reported as null)', () => {
    expect(validate(t.object(), null).errors).toEqual([
      { path: '', message: 'expected object, got null' },
    ]);
  });

  it('rejects an array (arrays are not plain objects)', () => {
    expect(validate(t.object(), [1, 2]).errors).toEqual([
      { path: '', message: 'expected object, got array' },
    ]);
  });

  it('rejects a primitive', () => {
    expect(validate(t.object(), 'x').errors).toEqual([
      { path: '', message: 'expected object, got string' },
    ]);
    expectInvalid(validate(t.object(), 5));
    expectInvalid(validate(t.object(), undefined));
  });
});

// ---------------------------------------------------------------------------
// object — with shape
// ---------------------------------------------------------------------------

describe('validate: object (with shape)', () => {
  const user = t.object({
    name: t.string(),
    age: t.number(),
  });

  it('accepts an object with all required fields valid', () => {
    expectValid(validate(user, { name: 'Ada', age: 36 }));
  });

  it('flags a missing required field at the field path', () => {
    const r = validate(user, { name: 'Ada' });
    expectInvalid(r);
    expect(r.errors).toEqual([
      { path: 'age', message: 'required field is missing' },
    ]);
  });

  it('flags a wrong-typed field at the field path', () => {
    const r = validate(user, { name: 'Ada', age: 'old' });
    expect(r.errors).toEqual([
      { path: 'age', message: 'expected number, got string' },
    ]);
  });

  it('collects multiple field errors', () => {
    const r = validate(user, { name: 1, age: 'x' });
    expect(r.errors).toEqual([
      { path: 'name', message: 'expected string, got number' },
      { path: 'age', message: 'expected number, got string' },
    ]);
  });

  it('allows unknown extra keys (validate-on-read leniency)', () => {
    // spec: docs/skill-state-format.md §6 "No lexicon police — validate on read"
    expectValid(validate(user, { name: 'Ada', age: 36, extra: 'ignored', more: [1] }));
  });

  it('rejects a non-object value for a shaped object', () => {
    expect(validate(user, null).errors).toEqual([
      { path: '', message: 'expected object, got null' },
    ]);
    expect(validate(user, [1]).errors).toEqual([
      { path: '', message: 'expected object, got array' },
    ]);
    expect(validate(user, 'x').errors).toEqual([
      { path: '', message: 'expected object, got string' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// optional fields
// ---------------------------------------------------------------------------

describe('validate: optional fields', () => {
  const spec = t.object({
    id: t.string(),
    note: t.string().optional(),
  });

  it('accepts an object omitting an optional field', () => {
    expectValid(validate(spec, { id: 'x' }));
  });

  it('accepts an object providing a valid optional field', () => {
    expectValid(validate(spec, { id: 'x', note: 'hi' }));
  });

  it('still validates an optional field when present', () => {
    const r = validate(spec, { id: 'x', note: 5 });
    expectInvalid(r);
    expect(r.errors).toEqual([
      { path: 'note', message: 'expected string, got number' },
    ]);
  });

  it('does not treat a missing required field as optional', () => {
    const r = validate(spec, { note: 'hi' });
    expect(r.errors).toEqual([
      { path: 'id', message: 'required field is missing' },
    ]);
  });

  it('treats an explicit undefined value for an optional field as present-and-invalid', () => {
    // hasOwnProperty is true for an explicit `undefined`, so the field is
    // considered present and validated against its type.
    const r = validate(spec, { id: 'x', note: undefined });
    expect(r.errors).toEqual([
      { path: 'note', message: 'expected string, got undefined' },
    ]);
  });

  it('treats an explicit undefined value for a required field as present-and-invalid', () => {
    const r = validate(spec, { id: undefined });
    expect(r.errors).toEqual([
      { path: 'id', message: 'expected string, got undefined' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// shape as top-level spec (bare Shape, not wrapped in t.object)
// ---------------------------------------------------------------------------

describe('validate: bare shape as spec', () => {
  const shape = {
    chatName: t.string(),
    messageCount: t.number(),
    createdAt: t.timestamp(),
  };

  it('accepts a valid record; field paths have no leading dot at root', () => {
    expectValid(
      validate(shape, {
        chatName: 'general',
        messageCount: 10,
        createdAt: '2026-07-12T00:00:00Z',
      }),
    );
  });

  it('reports root-level field errors with bare key paths', () => {
    const r = validate(shape, { chatName: 'general', messageCount: 'ten' });
    expect(r.errors).toEqual([
      { path: 'messageCount', message: 'expected number, got string' },
      { path: 'createdAt', message: 'required field is missing' },
    ]);
  });

  it('rejects a non-object at the root', () => {
    expect(validate(shape, null).errors).toEqual([
      { path: '', message: 'expected object, got null' },
    ]);
    expect(validate(shape, []).errors).toEqual([
      { path: '', message: 'expected object, got array' },
    ]);
  });

  it('allows unknown extra keys on a bare shape (validate-on-read leniency)', () => {
    // spec: docs/skill-state-format.md §6 "No lexicon police — validate on read"
    expectValid(
      validate(shape, {
        chatName: 'g',
        messageCount: 1,
        createdAt: '2026-07-12',
        extra: true,
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// nested / composite paths
// ---------------------------------------------------------------------------

describe('validate: nested composite paths', () => {
  const spec = t.object({
    user: t.object({
      name: t.string(),
      tags: t.array(t.string()),
    }),
    events: t.array(
      t.object({
        at: t.timestamp(),
        kind: t.enum('open', 'close'),
      }),
    ),
  });

  it('accepts a fully valid deep structure', () => {
    expectValid(
      validate(spec, {
        user: { name: 'Ada', tags: ['a', 'b'] },
        events: [
          { at: '2026-07-12T00:00:00Z', kind: 'open' },
          { at: '2026-07-12T01:00:00Z', kind: 'close' },
        ],
      }),
    );
  });

  it('reports a deeply nested field error with a dotted path', () => {
    const r = validate(spec, {
      user: { name: 5, tags: ['a', 'b'] },
      events: [],
    });
    expect(r.errors).toEqual([
      { path: 'user.name', message: 'expected string, got number' },
    ]);
  });

  it('reports a nested array item error with dot+index path', () => {
    const r = validate(spec, {
      user: { name: 'Ada', tags: ['a', 7] },
      events: [],
    });
    expect(r.errors).toEqual([
      { path: 'user.tags[1]', message: 'expected string, got number' },
    ]);
  });

  it('reports errors inside array-of-object with dot+index+dot path', () => {
    const r = validate(spec, {
      user: { name: 'Ada', tags: [] },
      events: [
        { at: 'nope', kind: 'open' },
        { at: '2026-07-12T00:00:00Z', kind: 'sideways' },
      ],
    });
    expect(r.errors).toEqual([
      { path: 'events[0].at', message: 'invalid timestamp: "nope"' },
      { path: 'events[1].kind', message: 'expected one of "open", "close"' },
    ]);
  });

  it('flags a missing nested object (whole subtree) at its own path', () => {
    const r = validate(spec, { events: [] });
    expect(r.errors).toEqual([
      { path: 'user', message: 'required field is missing' },
    ]);
  });

  it('flags a wrong-typed nested object at its own path', () => {
    const r = validate(spec, { user: 'not-an-object', events: [] });
    expect(r.errors).toEqual([
      { path: 'user', message: 'expected object, got string' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// result contract
// ---------------------------------------------------------------------------

describe('validate: result contract', () => {
  it('valid=true implies an empty errors array', () => {
    const r = validate(t.string(), 'ok');
    expect(r.valid).toBe(true);
    expect(r.errors).toEqual([]);
  });

  it('valid=false implies a non-empty errors array', () => {
    const r = validate(t.string(), 1);
    expect(r.valid).toBe(false);
    expect(r.errors.length).toBe(1);
  });

  it('every error has string path and message', () => {
    const r = validate(
      t.object({ a: t.string(), b: t.number() }),
      { a: 1, b: 'x' },
    );
    for (const e of r.errors) {
      expect(typeof e.path).toBe('string');
      expect(typeof e.message).toBe('string');
    }
  });

  it('mirrors the tg-summarizer delivery row shape from the design doc', () => {
    // Sanity: a real authored shape from docs/skill-state-format.md validates.
    const row = t.object({
      timestamp: t.timestamp(),
      destination: t.union(t.string(), t.object()),
      status: t.enum('sent', 'failed'),
      error: t.string().optional(),
    });
    expectValid(
      validate(row, {
        timestamp: '2026-07-12T00:00:00Z',
        destination: 'user@example.com',
        status: 'sent',
      }),
    );
    expectValid(
      validate(row, {
        timestamp: '2026-07-12T00:00:00Z',
        destination: { chatId: '123' },
        status: 'failed',
        error: 'boom',
      }),
    );
    const bad = validate(row, {
      timestamp: 'never',
      destination: 42,
      status: 'queued',
    });
    expect(bad.errors).toEqual([
      { path: 'timestamp', message: 'invalid timestamp: "never"' },
      { path: 'destination', message: 'did not match any union member' },
      { path: 'status', message: 'expected one of "sent", "failed"' },
    ]);
  });
});
