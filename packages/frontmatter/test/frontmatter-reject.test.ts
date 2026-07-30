/**
 * Exhaustive REJECTION tests for `parseFrontmatter(source)`.
 *
 * The accepted grammar is the *closed* `lockVersion: 1` subset, NOT "whatever
 * YAML accepts" (docs/compiler-design.md "Frontmatter parsing" — the subset
 * "becomes part of the lockVersion: 1 spec"). Anything outside the subset must
 * be REJECTED as data — `{ ok: false, errors: [...] }`, never a throw and never
 * a silent half-parse. Each error must be agent-readable: a real 1-based source
 * line number, a message that names the offending construct, and a fix hint.
 *
 * These tests assert exactly that: rejection, a positive line number pointing at
 * the real source line, and a message that identifies the construct.
 *
 * Where current src disagrees with the constraints (it silently mis-parses an
 * input the subset forbids instead of rejecting it), the test is written to the
 * SPEC and left failing, marked `// spec: <reference>` for a later fixer.
 */

import { describe, it, expect } from 'vitest';
import { parseFrontmatter } from '../src/index.js';
import type { FrontmatterError, FrontmatterResult } from '../src/index.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a document: opening `---` is line 1, so `lines[0]` is line 2, etc. */
function fm(...lines: string[]): string {
  return ['---', ...lines, '---', '', 'the body'].join('\n');
}

/**
 * Assert the source is rejected. Verifies the discriminated result is
 * `{ ok: false }`, that there is at least one error, and that EVERY error is
 * well-formed (positive integer line, non-empty message, non-empty fix — never
 * a silent half-parse with empty diagnostics). Returns the error list.
 */
function expectReject(source: string): FrontmatterError[] {
  const r: FrontmatterResult = parseFrontmatter(source);
  expect(r.ok).toBe(false);
  if (r.ok) {
    throw new Error(
      `expected rejection but parsed ok: ${JSON.stringify(r.frontmatter)}`,
    );
  }
  expect(Array.isArray(r.errors)).toBe(true);
  expect(r.errors.length).toBeGreaterThan(0);
  for (const e of r.errors) {
    expect(typeof e.line).toBe('number');
    expect(Number.isInteger(e.line)).toBe(true);
    expect(e.line).toBeGreaterThan(0);
    expect(typeof e.message).toBe('string');
    expect(e.message.length).toBeGreaterThan(0);
    expect(typeof e.fix).toBe('string');
    expect(e.fix.length).toBeGreaterThan(0);
  }
  return r.errors;
}

/** The primary (first) error — the one an agent reads first. */
function primary(errors: FrontmatterError[]): FrontmatterError {
  expect(errors.length).toBeGreaterThan(0);
  return errors[0]!;
}

// ---------------------------------------------------------------------------
// Anchors, aliases, tags (& * !) — value position
// ---------------------------------------------------------------------------

describe('anchors / aliases / tags are rejected', () => {
  it('rejects an anchor definition (&) as a value', () => {
    const e = primary(expectReject(fm('key: &anchor hello')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/anchor|alias|tag/i);
  });

  it('rejects an alias reference (*) as a value', () => {
    const e = primary(expectReject(fm('key: *ref')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/anchor|alias|tag/i);
  });

  it('rejects a shorthand tag (!!str) as a value', () => {
    const e = primary(expectReject(fm('num: !!str 123')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/anchor|alias|tag/i);
  });

  it('rejects a custom tag (!Foo) as a value', () => {
    const e = primary(expectReject(fm('x: !CustomTag value')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/anchor|alias|tag/i);
  });

  it('reports the correct line for an anchor on a later key', () => {
    const e = primary(expectReject(fm('first: ok', 'second: &a boom')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/anchor|alias|tag/i);
  });

  it('rejects an anchor/alias inside a list item', () => {
    const e = primary(expectReject(fm('items:', '  - &a scalar')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/anchor|alias|tag/i);
  });
});

// ---------------------------------------------------------------------------
// Multiline block scalars (| and >)
// ---------------------------------------------------------------------------

describe('multiline block scalars (| and >) are rejected', () => {
  it('rejects a literal block scalar (|)', () => {
    const e = primary(expectReject(fm('text: |', '  line one', '  line two')));
    expect(e.line).toBe(2); // the `text: |` line, reported first
    expect(e.message).toMatch(/block scalar|multiline/i);
  });

  it('rejects a folded block scalar (>)', () => {
    const e = primary(expectReject(fm('text: >', '  folded content')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/block scalar|multiline/i);
  });

  it('rejects a bare | with no body', () => {
    const e = primary(expectReject(fm('text: |')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/block scalar|multiline/i);
  });

  it('rejects a block scalar inside a list item', () => {
    const e = primary(expectReject(fm('items:', '  - | inline')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/block scalar|anchor/i);
  });
});

// ---------------------------------------------------------------------------
// Nested mappings beyond the allowed level
// ---------------------------------------------------------------------------

describe('nested mappings beyond the allowed level are rejected', () => {
  it('rejects a mapping value under an empty key', () => {
    const e = primary(expectReject(fm('parent:', '  child: value')));
    expect(e.line).toBe(3); // the nested child line
    expect(e.message).toMatch(/nested mapping/i);
  });

  it('rejects deeply nested mappings', () => {
    const e = primary(expectReject(fm('a:', '  b:', '    c: 1')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/nested mapping/i);
  });

  it('rejects an inline flow mapping ({ }) as a top-level value', () => {
    const e = primary(expectReject(fm('obj: {a: 1, b: 2}')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/flow mapping|nested/i);
  });

  it('rejects an empty inline flow mapping', () => {
    const e = primary(expectReject(fm('obj: {}')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/flow mapping|nested/i);
  });

  it('rejects a nested value inside a list-item object (2nd level)', () => {
    // items:
    //   - name: a
    //     meta:      <- object field with...
    //       k: v     <- ...a nested mapping under it (line 5)
    const e = primary(
      expectReject(fm('items:', '  - name: a', '    meta:', '      k: v')),
    );
    expect(e.line).toBe(5);
    expect(e.message).toMatch(/nested value|list-item object|flat scalar/i);
  });

  it("rejects a flow-mapping value inside a list-item object field", () => {
    const e = primary(expectReject(fm('items:', '  - k: {a: 1}')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/unsupported value|list-item object/i);
  });

  it("rejects a flow-sequence value inside a list-item object field", () => {
    const e = primary(expectReject(fm('items:', '  - k: [1, 2]')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/unsupported value|list-item object/i);
  });

  it('rejects an inline flow mapping as a whole list item', () => {
    // spec: docs/compiler-design.md "Frontmatter parsing" + task constraints —
    // inline flow mappings `{...}` are OUTSIDE the subset and must be rejected
    // everywhere, including as a sequence item. Current src mis-parses `- {b: 1}`
    // into a bogus object whose key is the literal `{b` (KEY_RE matches the `{`),
    // silently half-parsing an input the subset forbids. Left failing for a fixer.
    const e = primary(expectReject(fm('items:', '  - {b: 1}')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/flow mapping|nested collection|list item/i);
  });
});

// ---------------------------------------------------------------------------
// Nested collections inside sequences / flow sequences
// ---------------------------------------------------------------------------

describe('nested collections inside sequences are rejected', () => {
  it('rejects a nested flow sequence inside a flow sequence', () => {
    const e = primary(expectReject(fm('a: [1, [2, 3]]')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/nested collection|flow sequence/i);
  });

  it('rejects a flow mapping inside a flow sequence', () => {
    const e = primary(expectReject(fm('a: [{b: 1}]')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/nested collection|flow sequence/i);
  });

  it('rejects a flow sequence as a whole list item', () => {
    const e = primary(expectReject(fm('items:', '  - [1, 2]')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/nested collection|list item/i);
  });

  it('rejects a flow mapping literal as a whole list item', () => {
    // `- {b: 1}` covered under nested-mapping suite (spec-failing). Here the
    // sibling case: an explicit flow *collection* opener as an item is rejected
    // only when it starts with `[`; see that suite for the `{` gap.
    const e = primary(expectReject(fm('rows:', '  - [a, b]')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/nested collection|list item/i);
  });
});

// ---------------------------------------------------------------------------
// Duplicate keys
// ---------------------------------------------------------------------------

describe('duplicate keys are rejected', () => {
  it('rejects a duplicate top-level key', () => {
    const e = primary(expectReject(fm('x: 1', 'y: 2', 'x: 3')));
    expect(e.line).toBe(4); // the second `x`
    expect(e.message).toMatch(/duplicate key/i);
    expect(e.message).toContain('x');
  });

  it('rejects a duplicate quoted key that resolves to the same name', () => {
    const e = primary(expectReject(fm('name: a', '"name": b')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/duplicate key/i);
  });

  it('rejects a duplicate key inside a list-item object', () => {
    const e = primary(expectReject(fm('items:', '  - a: 1', '    a: 2')));
    expect(e.line).toBe(4);
    expect(e.message).toMatch(/duplicate key/i);
  });
});

// ---------------------------------------------------------------------------
// Unterminated frontmatter block
// ---------------------------------------------------------------------------

describe('unterminated frontmatter block is rejected', () => {
  it('rejects a block with no closing --- delimiter', () => {
    const src = '---\nkey: value\nmore: data\n';
    const e = primary(expectReject(src));
    expect(e.line).toBe(1);
    expect(e.message).toMatch(/unterminated frontmatter|closing '---'/i);
    expect(e.fix).toMatch(/---/);
  });

  it('rejects an opening --- immediately followed by EOF', () => {
    const e = primary(expectReject('---\n'));
    expect(e.line).toBe(1);
    expect(e.message).toMatch(/unterminated frontmatter|closing '---'/i);
  });

  it('rejects an opening --- with content but no close, no trailing newline', () => {
    const e = primary(expectReject('---\nkey: value'));
    expect(e.line).toBe(1);
    expect(e.message).toMatch(/unterminated frontmatter|closing '---'/i);
  });
});

// ---------------------------------------------------------------------------
// Root must be a mapping (no root sequence, no root scalar-ish garbage)
// ---------------------------------------------------------------------------

describe('root shape violations are rejected', () => {
  it('rejects a sequence at the document root', () => {
    const e = primary(expectReject(fm('- item1', '- item2')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/root must be a mapping|sequence/i);
  });

  it('rejects a stray sequence item where a key is expected', () => {
    const e = primary(expectReject(fm('key: value', '- stray')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/sequence item|mapping key/i);
  });
});

// ---------------------------------------------------------------------------
// Garbage / malformed lines
// ---------------------------------------------------------------------------

describe('garbage and malformed lines are rejected', () => {
  it('rejects a line with no colon (not a key: value)', () => {
    const e = primary(expectReject(fm('this is not yaml')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/key: value|expected/i);
  });

  it("rejects 'key:value' with no space after the colon", () => {
    const e = primary(expectReject(fm('key:value')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/key: value|expected/i);
    expect(e.fix).toMatch(/space|colon/i);
  });

  it('rejects a line that is only a colon-prefixed value (no key)', () => {
    const e = primary(expectReject(fm(': orphan value')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/key: value|expected/i);
  });

  it('rejects unexpected extra indentation on a top-level sibling', () => {
    const e = primary(expectReject(fm('a: 1', '  b: 2')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/unexpected indentation/i);
  });

  it('rejects tabs used for indentation', () => {
    const e = primary(expectReject(fm('\tkey: value')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/tab/i);
    expect(e.fix).toMatch(/space/i);
  });
});

// ---------------------------------------------------------------------------
// Flow sequence structural errors
// ---------------------------------------------------------------------------

describe('flow sequence structural errors are rejected', () => {
  it("rejects an unterminated flow sequence (missing ])", () => {
    const e = primary(expectReject(fm('a: [1, 2, 3')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/unterminated flow sequence|missing ']'/i);
  });

  it("rejects unexpected content after the closing ]", () => {
    const e = primary(expectReject(fm('a: [1, 2] trailing')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/after ']'|unexpected content/i);
  });
});

// ---------------------------------------------------------------------------
// Quoted-string errors
// ---------------------------------------------------------------------------

describe('quoted string errors are rejected', () => {
  it('rejects an unterminated double-quoted string', () => {
    const e = primary(expectReject(fm('key: "no closing quote')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/unterminated.*double.*quot|double.*quot.*unterminated/i);
  });

  it('rejects an unterminated single-quoted string', () => {
    const e = primary(expectReject(fm("key: 'no closing quote")));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/unterminated.*single.*quot/i);
  });

  it('rejects content after a closing double quote', () => {
    const e = primary(expectReject(fm('key: "value" garbage')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/after closing.*quot|unexpected content/i);
  });

  it('rejects content after a closing single quote', () => {
    const e = primary(expectReject(fm("key: 'value' garbage")));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/after closing.*quot|unexpected content/i);
  });

  it('rejects an invalid \\u escape in a double-quoted string', () => {
    const e = primary(expectReject(fm('key: "bad \\uZZZZ escape"')));
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/\\u|escape/i);
  });
});

// ---------------------------------------------------------------------------
// Block-sequence item errors
// ---------------------------------------------------------------------------

describe('block sequence item errors are rejected', () => {
  it("rejects a dash with no space before the value ('-foo')", () => {
    const e = primary(expectReject(fm('items:', '  -foo')));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/space after '-'|missing space/i);
  });

  it('rejects a bare dash followed by an indented block (multi-line item form)', () => {
    const e = primary(expectReject(fm('items:', '  -', '    a: 1')));
    expect(e.line).toBe(4);
    expect(e.message).toMatch(/multi-line list item/i);
  });
});
