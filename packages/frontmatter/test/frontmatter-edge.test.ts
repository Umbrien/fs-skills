/**
 * Exhaustive EDGE-CASE unit tests for `parseFrontmatter(source)`.
 *
 * Behavior under test comes from src/frontmatter.ts, cross-checked against the
 * lockVersion:1 subset spec and the constraints handed to the implementor:
 *   - docs/skill-state-format.md (task.md frontmatter usage; validate-on-read).
 *   - docs/compiler-design.md §"Frontmatter parsing" + Implementation order §2
 *     (hand-rolled, no YAML dep, browser-safe, subset-only, REJECT out-of-subset
 *     input with precise errors — "never silently half-parsed").
 *
 * Focus: line endings (CRLF), BOM, whitespace variation, empty values,
 * colons/hashes inside/outside quotes, unicode, comments, delimiter variants,
 * frontmatter-not-at-byte-0, very long lines, empty input.
 *
 * Where src disagrees with the docs/constraints, the test is written to the
 * DOCS and left FAILING on purpose, marked `// spec: <reference>` for a later
 * fixer. Search this file for `spec:` to find them.
 */

import { describe, it, expect } from 'vitest';
import { parseFrontmatter } from '../src/index.js';
import type { FrontmatterResult, Frontmatter } from '../src/index.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Assert success and return the (possibly null) parsed mapping. */
function ok(r: FrontmatterResult): Frontmatter | null {
  if (!r.ok) {
    throw new Error(
      'expected ok:true, got errors: ' + JSON.stringify(r.errors),
    );
  }
  return r.frontmatter;
}

/** Assert success and return the parsed mapping (must be present, non-null). */
function fm(r: FrontmatterResult): Frontmatter {
  const f = ok(r);
  if (f === null) throw new Error('expected a frontmatter mapping, got null');
  return f;
}

/** Assert success and return the body string. */
function body(r: FrontmatterResult): string {
  if (!r.ok) {
    throw new Error(
      'expected ok:true, got errors: ' + JSON.stringify(r.errors),
    );
  }
  return r.body;
}

/** Assert failure and return the errors array. */
function err(r: FrontmatterResult) {
  if (r.ok) {
    throw new Error('expected ok:false, got frontmatter: ' + JSON.stringify(r.frontmatter));
  }
  // Every error must carry the full agent-readable triple.
  for (const e of r.errors) {
    expect(typeof e.line).toBe('number');
    expect(e.line).toBeGreaterThanOrEqual(1);
    expect(e.message.length).toBeGreaterThan(0);
    expect(e.fix.length).toBeGreaterThan(0);
  }
  return r.errors;
}

/** Wrap frontmatter body text between delimiters, with a trailing body. */
function doc(inner: string): string {
  return '---\n' + inner + '\n---\nbody';
}

// ===========================================================================
// Absent frontmatter — a normal case, never an error
// ===========================================================================

describe('absent frontmatter', () => {
  it('empty string → no frontmatter, empty body', () => {
    const r = parseFrontmatter('');
    expect(ok(r)).toBeNull();
    expect(body(r)).toBe('');
  });

  it('plain markdown with no leading --- → null frontmatter, whole source as body', () => {
    const src = '# Title\n\nsome text\n';
    const r = parseFrontmatter(src);
    expect(ok(r)).toBeNull();
    expect(body(r)).toBe(src);
  });

  it('leading blank line before --- → treated as no frontmatter', () => {
    const src = '\n---\nk: v\n---\nbody';
    const r = parseFrontmatter(src);
    expect(ok(r)).toBeNull();
    expect(body(r)).toBe(src);
  });

  it('leading content before --- → treated as no frontmatter', () => {
    const src = 'x\n---\nk: v\n---\nbody';
    const r = parseFrontmatter(src);
    expect(ok(r)).toBeNull();
    expect(body(r)).toBe(src);
  });

  it('leading space before --- → not at byte 0, treated as no frontmatter', () => {
    const src = ' ---\nk: v\n---\nbody';
    const r = parseFrontmatter(src);
    expect(ok(r)).toBeNull();
    expect(body(r)).toBe(src);
  });
});

// ===========================================================================
// Empty / whitespace-only frontmatter blocks
// ===========================================================================

describe('empty frontmatter block', () => {
  it('--- immediately followed by --- → empty mapping {} (present but no keys)', () => {
    const r = parseFrontmatter('---\n---\nbody');
    expect(fm(r)).toEqual({});
    expect(body(r)).toBe('body');
  });

  it('block containing only blank lines → {}', () => {
    const r = parseFrontmatter('---\n\n\n---\nbody');
    expect(fm(r)).toEqual({});
  });

  it('block containing only whitespace-only lines → {}', () => {
    const r = parseFrontmatter('---\n   \n\t\n---\nbody');
    expect(fm(r)).toEqual({});
  });

  it('block containing only a full-line comment → {}', () => {
    const r = parseFrontmatter('---\n# just a comment\n---\nbody');
    expect(fm(r)).toEqual({});
  });

  it('distinguishes {} (empty block) from null (no block)', () => {
    expect(ok(parseFrontmatter('---\n---\n'))).toEqual({});
    expect(ok(parseFrontmatter('no block here'))).toBeNull();
  });
});

// ===========================================================================
// Delimiter variants
// ===========================================================================

describe('delimiter variants', () => {
  it('opening --- with trailing spaces and tabs is accepted', () => {
    const r = parseFrontmatter('--- \t \nk: v\n---\nbody');
    expect(fm(r)).toEqual({ k: 'v' });
  });

  it('closing --- with trailing spaces is accepted', () => {
    const r = parseFrontmatter('---\nk: v\n--- \nbody');
    expect(fm(r)).toEqual({ k: 'v' });
    expect(body(r)).toBe('body');
  });

  it('four dashes at start (----) is NOT an opening delimiter', () => {
    const src = '----\nk: v\n----\nbody';
    const r = parseFrontmatter(src);
    expect(ok(r)).toBeNull();
    expect(body(r)).toBe(src);
  });

  it('four dashes (----) is NOT a closing delimiter → unterminated', () => {
    const errs = err(parseFrontmatter('---\nk: v\n----\nbody'));
    expect(errs[0].message).toMatch(/unterminated/i);
    expect(errs[0].line).toBe(1);
  });

  it('opening --- with no closing delimiter → single unterminated error at line 1', () => {
    const errs = err(parseFrontmatter('---\nk: v\nbody with no close'));
    expect(errs).toHaveLength(1);
    expect(errs[0].line).toBe(1);
    expect(errs[0].message).toMatch(/no closing '---'/);
  });

  it('bare --- at EOF (no newline) → unterminated', () => {
    err(parseFrontmatter('---'));
  });

  it('--- then newline then EOF → unterminated (no closing)', () => {
    err(parseFrontmatter('---\n'));
  });

  it('two-dashes is not a delimiter', () => {
    const src = '--\nk: v\n--\nbody';
    expect(ok(parseFrontmatter(src))).toBeNull();
  });
});

// ===========================================================================
// BOM
// ===========================================================================

describe('BOM (U+FEFF)', () => {
  it('BOM immediately before opening --- is consumed; frontmatter parses', () => {
    const r = parseFrontmatter('﻿---\nk: v\n---\nbody');
    expect(fm(r)).toEqual({ k: 'v' });
    expect(body(r)).toBe('body');
  });

  it('BOM + CRLF + frontmatter parses', () => {
    const r = parseFrontmatter('﻿---\r\nk: v\r\n---\r\nbody');
    expect(fm(r)).toEqual({ k: 'v' });
    expect(body(r)).toBe('body');
  });

  it('BOM with no frontmatter → null; BOM retained in body verbatim', () => {
    const r = parseFrontmatter('﻿hello');
    expect(ok(r)).toBeNull();
    expect(body(r)).toBe('﻿hello');
  });
});

// ===========================================================================
// Line endings — CRLF
// ===========================================================================

describe('CRLF line endings', () => {
  it('parses a CRLF frontmatter block', () => {
    const r = parseFrontmatter('---\r\nkey: val\r\n---\r\nbody line');
    expect(fm(r)).toEqual({ key: 'val' });
    expect(body(r)).toBe('body line');
  });

  it('multiple CRLF entries parse and body keeps its internal CRLFs verbatim', () => {
    const r = parseFrontmatter('---\r\na: 1\r\nb: 2\r\n---\r\nbody\r\nmore');
    expect(fm(r)).toEqual({ a: 1, b: 2 });
    expect(body(r)).toBe('body\r\nmore');
  });

  it('CRLF, opening delimiter only, no close → unterminated', () => {
    err(parseFrontmatter('---\r\nk: v'));
  });

  it('values do not retain a stray trailing \\r', () => {
    const r = parseFrontmatter('---\r\nk: value\r\n---\r\nbody');
    expect(fm(r).k).toBe('value');
  });
});

// ===========================================================================
// Body extraction
// ===========================================================================

describe('body extraction', () => {
  it('body is everything after the closing delimiter, verbatim', () => {
    const r = parseFrontmatter('---\nk: v\n---\nline1\nline2\n');
    expect(body(r)).toBe('line1\nline2\n');
  });

  it('body preserves a trailing newline', () => {
    expect(body(parseFrontmatter('---\nk: v\n---\nx\n'))).toBe('x\n');
  });

  it('closing delimiter at EOF (no trailing newline) → empty body', () => {
    expect(body(parseFrontmatter('---\nk: v\n---'))).toBe('');
  });

  it('closing delimiter followed by only a newline → empty body', () => {
    expect(body(parseFrontmatter('---\nk: v\n---\n'))).toBe('');
  });

  it('body may itself contain --- lines (only the first closes the block)', () => {
    const r = parseFrontmatter('---\nk: v\n---\nintro\n---\noutro');
    expect(fm(r)).toEqual({ k: 'v' });
    expect(body(r)).toBe('intro\n---\noutro');
  });
});

// ===========================================================================
// Whitespace variations
// ===========================================================================

describe('whitespace variations', () => {
  it('single space after colon is the canonical form', () => {
    expect(fm(parseFrontmatter(doc('k: v')))).toEqual({ k: 'v' });
  });

  it('extra spaces around the colon are tolerated', () => {
    expect(fm(parseFrontmatter(doc('key : value')))).toEqual({ key: 'value' });
  });

  it('multiple spaces after the colon collapse (value trimmed of leading ws)', () => {
    expect(fm(parseFrontmatter(doc('k:     v')))).toEqual({ k: 'v' });
  });

  it('a tab after the colon separates key and value', () => {
    expect(fm(parseFrontmatter('---\nk:\tv\n---\nbody'))).toEqual({ k: 'v' });
  });

  it('trailing spaces on a value are stripped', () => {
    expect(fm(parseFrontmatter(doc('k: value   '))).k).toBe('value');
  });

  it('the first key sets the indent baseline; a consistent indent is fine', () => {
    expect(fm(parseFrontmatter('---\n    k: v\n---\nbody'))).toEqual({ k: 'v' });
  });

  it('blank lines between entries are ignored', () => {
    const r = parseFrontmatter('---\n\na: 1\n\n\nb: 2\n\n---\nbody');
    expect(fm(r)).toEqual({ a: 1, b: 2 });
  });

  it('a whitespace-only line between entries is ignored', () => {
    const r = parseFrontmatter('---\na: 1\n   \nb: 2\n---\nbody');
    expect(fm(r)).toEqual({ a: 1, b: 2 });
  });

  it('a key line indented MORE than its siblings is rejected', () => {
    const errs = err(parseFrontmatter('---\na: 1\n  b: 2\n---\nbody'));
    expect(errs[0].line).toBe(3);
    expect(errs[0].message).toMatch(/unexpected indentation/i);
  });

  it('tabs used for indentation are rejected', () => {
    const errs = err(parseFrontmatter('---\n\tk: v\n---\nbody'));
    expect(errs[0].message).toMatch(/tab/i);
    expect(errs[0].line).toBe(2);
  });
});

// ===========================================================================
// Empty values
// ===========================================================================

describe('empty values', () => {
  it('key with nothing after the colon → null', () => {
    expect(fm(parseFrontmatter(doc('k:')))).toEqual({ k: null });
  });

  it('key with only trailing spaces after the colon → null', () => {
    expect(fm(parseFrontmatter('---\nk:   \n---\nbody'))).toEqual({ k: null });
  });

  it('key with only a comment after the colon → null', () => {
    expect(fm(parseFrontmatter(doc('k:  # comment')))).toEqual({ k: null });
  });

  it('explicit null spellings all map to null', () => {
    expect(fm(parseFrontmatter(doc('a: null\nb: Null\nc: NULL\nd: ~')))).toEqual({
      a: null, b: null, c: null, d: null,
    });
  });

  it('empty double-quoted string is "" (a string, not null)', () => {
    expect(fm(parseFrontmatter(doc('k: ""')))).toEqual({ k: '' });
  });

  it('empty single-quoted string is "" (a string, not null)', () => {
    expect(fm(parseFrontmatter(doc("k: ''")))).toEqual({ k: '' });
  });
});

// ===========================================================================
// Scalar typing
// ===========================================================================

describe('scalar typing', () => {
  it('integers and negatives parse to numbers', () => {
    expect(fm(parseFrontmatter(doc('a: 42\nb: -42\nc: 0')))).toEqual({ a: 42, b: -42, c: 0 });
  });

  it('floats and exponents parse to numbers', () => {
    expect(fm(parseFrontmatter(doc('a: 1.5\nb: 3e2\nc: -0.25')))).toEqual({
      a: 1.5, b: 300, c: -0.25,
    });
  });

  it('leading-zero numbers stay strings (007)', () => {
    expect(fm(parseFrontmatter(doc('k: 007'))).k).toBe('007');
  });

  it('explicit-plus numbers stay strings (+5)', () => {
    expect(fm(parseFrontmatter(doc('k: +5'))).k).toBe('+5');
  });

  it('hex/octal literals stay strings (0xFF)', () => {
    expect(fm(parseFrontmatter(doc('k: 0xFF'))).k).toBe('0xFF');
  });

  it('a trailing-dot number stays a string (1.)', () => {
    expect(fm(parseFrontmatter(doc('k: 1.'))).k).toBe('1.');
  });

  it('boolean spellings parse to booleans', () => {
    expect(fm(parseFrontmatter(doc('a: true\nb: false\nc: True\nd: False\ne: TRUE\nf: FALSE')))).toEqual({
      a: true, b: false, c: true, d: false, e: true, f: false,
    });
  });

  it('YAML special floats .inf/.nan are NOT recognized → stay strings', () => {
    expect(fm(parseFrontmatter(doc('a: .inf\nb: .nan')))).toEqual({ a: '.inf', b: '.nan' });
  });

  it('quoted numbers stay strings', () => {
    expect(fm(parseFrontmatter(doc('k: "42"'))).k).toBe('42');
  });

  it('quoted booleans stay strings', () => {
    expect(fm(parseFrontmatter(doc('k: "true"'))).k).toBe('true');
  });

  it('quoted null stays a string', () => {
    expect(fm(parseFrontmatter(doc("k: 'null'"))).k).toBe('null');
  });

  it('timestamp-shaped values stay plain strings (validation is @skill-state/t)', () => {
    // docs/skill-state-format.md: createdAt is t.timestamp(); the parser must
    // NOT coerce or validate the shape — it stays a plain string.
    expect(fm(parseFrontmatter(doc('createdAt: 2026-07-12T10-30-00Z'))).createdAt)
      .toBe('2026-07-12T10-30-00Z');
  });

  it('date-only and time-only values stay strings', () => {
    expect(fm(parseFrontmatter(doc('d: 2026-07-12\nt: 10:30:00')))).toEqual({
      d: '2026-07-12', t: '10:30:00',
    });
  });
});

// ===========================================================================
// Colons and hashes inside / outside strings
// ===========================================================================

describe('colons and hashes', () => {
  it('a colon inside a double-quoted value is preserved', () => {
    expect(fm(parseFrontmatter(doc('k: "a: b"'))).k).toBe('a: b');
  });

  it('a colon in an unquoted value (URL) is preserved', () => {
    expect(fm(parseFrontmatter(doc('k: http://x:8080/a'))).k).toBe('http://x:8080/a');
  });

  it('a colon in a key requires quoting', () => {
    expect(fm(parseFrontmatter(doc('"a:b": v')))['a:b']).toBe('v');
  });

  it('a hash with no preceding space is part of an unquoted value', () => {
    expect(fm(parseFrontmatter(doc('k: a#b'))).k).toBe('a#b');
  });

  it('a hash preceded by whitespace starts a trailing comment (stripped)', () => {
    expect(fm(parseFrontmatter(doc('k: a # b'))).k).toBe('a');
  });

  it('a hash inside a double-quoted value is preserved', () => {
    expect(fm(parseFrontmatter(doc('k: "a # b"'))).k).toBe('a # b');
  });

  it('a colon AND a hash inside a quoted value are both preserved', () => {
    expect(fm(parseFrontmatter(doc('k: "a: b # c"'))).k).toBe('a: b # c');
  });
});

// ===========================================================================
// Quoting: escapes, doubling, unterminated, junk after quote
// ===========================================================================

describe('quoting', () => {
  it('double-quote escapes \\n \\t are decoded', () => {
    expect(fm(parseFrontmatter(doc('k: "a\\nb\\tc"'))).k).toBe('a\nb\tc');
  });

  it('double-quote \\uXXXX escape is decoded', () => {
    expect(fm(parseFrontmatter(doc('k: "\\u00e9"'))).k).toBe('é');
  });

  it('invalid \\u escape (too few hex digits) is rejected', () => {
    const errs = err(parseFrontmatter(doc('k: "\\u12"')));
    expect(errs[0].message).toMatch(/\\u/);
  });

  it("single-quote '' is an escaped single quote", () => {
    expect(fm(parseFrontmatter(doc("k: 'it''s'"))).k).toBe("it's");
  });

  it('single-quoted string does NOT process backslash escapes', () => {
    expect(fm(parseFrontmatter(doc("k: 'a\\nb'"))).k).toBe('a\\nb');
  });

  it('whitespace-only quoted value is preserved verbatim', () => {
    expect(fm(parseFrontmatter(doc('k: "   "'))).k).toBe('   ');
  });

  it('unterminated double-quoted string is rejected', () => {
    const errs = err(parseFrontmatter(doc('k: "abc')));
    expect(errs[0].message).toMatch(/unterminated double-quoted/i);
  });

  it('unterminated single-quoted string is rejected', () => {
    const errs = err(parseFrontmatter(doc("k: 'abc")));
    expect(errs[0].message).toMatch(/unterminated single-quoted/i);
  });

  it('junk after a closing double quote is rejected', () => {
    const errs = err(parseFrontmatter(doc('k: "a" b')));
    expect(errs[0].message).toMatch(/after closing double quote/i);
  });

  it('a comment after a closing quote is allowed', () => {
    expect(fm(parseFrontmatter(doc('k: "a" # ok'))).k).toBe('a');
  });

  it('quoted keys preserve interior spaces', () => {
    expect(fm(parseFrontmatter(doc('" a ": v')))[' a ']).toBe('v');
  });
});

// ===========================================================================
// Comments
// ===========================================================================

describe('comments', () => {
  it('a full-line comment is ignored', () => {
    expect(fm(parseFrontmatter('---\n# hello\nk: v\n---\nbody'))).toEqual({ k: 'v' });
  });

  it('an indented full-line comment is ignored', () => {
    expect(fm(parseFrontmatter('---\nk: v\n   # indented comment\n---\nbody'))).toEqual({ k: 'v' });
  });

  it('a trailing comment on a scalar value is stripped', () => {
    expect(fm(parseFrontmatter(doc('k: v # comment'))).k).toBe('v');
  });

  it('a line whose key would start with # is treated as a comment, not a key', () => {
    // '#k: v' is a full-line comment → contributes no key.
    expect(fm(parseFrontmatter('---\n#k: v\n---\nbody'))).toEqual({});
  });
});

// ===========================================================================
// Unicode
// ===========================================================================

describe('unicode', () => {
  it('unicode keys and values round-trip', () => {
    expect(fm(parseFrontmatter(doc('café: résumé')))).toEqual({ café: 'résumé' });
  });

  it('CJK content round-trips', () => {
    expect(fm(parseFrontmatter(doc('名前: 日本語')))['名前']).toBe('日本語');
  });

  it('emoji in a value round-trips', () => {
    expect(fm(parseFrontmatter(doc('k: hi 👋🏽 there'))).k).toBe('hi 👋🏽 there');
  });

  it('emoji in a quoted value round-trips', () => {
    expect(fm(parseFrontmatter(doc('k: "🎉 party"'))).k).toBe('🎉 party');
  });
});

// ===========================================================================
// Flow sequences [a, b]
// ===========================================================================

describe('flow sequences', () => {
  it('parses a flow sequence of mixed scalars', () => {
    expect(fm(parseFrontmatter(doc('k: [1, "two", true, null]'))).k).toEqual([1, 'two', true, null]);
  });

  it('empty flow sequence → []', () => {
    expect(fm(parseFrontmatter(doc('k: []'))).k).toEqual([]);
  });

  it('trailing comma is tolerated', () => {
    expect(fm(parseFrontmatter(doc('k: [1, 2,]'))).k).toEqual([1, 2]);
  });

  it('a comment after the closing bracket is allowed', () => {
    expect(fm(parseFrontmatter(doc('k: [1, 2] # c'))).k).toEqual([1, 2]);
  });

  it('commas inside a quoted element are not separators', () => {
    expect(fm(parseFrontmatter(doc('k: ["a, b", c]'))).k).toEqual(['a, b', 'c']);
  });

  it('unterminated flow sequence is rejected', () => {
    const errs = err(parseFrontmatter(doc('k: [1, 2')));
    expect(errs[0].message).toMatch(/unterminated flow sequence/i);
  });

  it('nested collections inside a flow sequence are rejected', () => {
    const errs = err(parseFrontmatter(doc('k: [1, [2]]')));
    expect(errs[0].message).toMatch(/nested collections/i);
  });
});

// ===========================================================================
// Block sequences
// ===========================================================================

describe('block sequences', () => {
  it('parses a block sequence of scalars', () => {
    expect(fm(parseFrontmatter('---\nk:\n  - a\n  - b\n---\nbody')).k).toEqual(['a', 'b']);
  });

  it('block-sequence items are type-inferred like scalars', () => {
    const r = parseFrontmatter('---\nk:\n  - 1\n  - true\n  - null\n  - "x"\n---\nbody');
    expect(fm(r).k).toEqual([1, true, null, 'x']);
  });

  it('a bare dash is a null item', () => {
    expect(fm(parseFrontmatter('---\nk:\n  -\n  - a\n---\nbody')).k).toEqual([null, 'a']);
  });

  it('parses one-level object items with aligned continuation fields', () => {
    const r = parseFrontmatter('---\nitems:\n  - id: 1\n    name: x\n  - id: 2\n    name: y\n---\nbody');
    expect(fm(r).items).toEqual([{ id: 1, name: 'x' }, { id: 2, name: 'y' }]);
  });

  it('missing space after dash is rejected', () => {
    const errs = err(parseFrontmatter('---\nk:\n  -a\n---\nbody'));
    expect(errs[0].message).toMatch(/missing space after '-'/i);
  });
});

// ===========================================================================
// Out-of-subset rejections
// ===========================================================================

describe('rejections (outside the lockVersion:1 subset)', () => {
  it('root-level sequence is rejected', () => {
    const errs = err(parseFrontmatter('---\n- a\n- b\n---\nbody'));
    expect(errs[0].message).toMatch(/root must be a mapping/i);
    expect(errs[0].line).toBe(2);
  });

  it('nested mapping (key: then indented key:) is rejected', () => {
    const errs = err(parseFrontmatter('---\nk:\n  a: 1\n---\nbody'));
    expect(errs[0].message).toMatch(/nested mappings/i);
  });

  it('inline flow mapping { } is rejected', () => {
    const errs = err(parseFrontmatter(doc('k: {a: 1}')));
    expect(errs[0].message).toMatch(/flow mappings/i);
  });

  it('anchor (&) is rejected', () => {
    expect(err(parseFrontmatter(doc('k: &anchor v')))[0].message).toMatch(/anchors/i);
  });

  it('alias (*) is rejected', () => {
    expect(err(parseFrontmatter(doc('k: *ref')))[0].message).toMatch(/anchors|alias/i);
  });

  it('tag (!) is rejected', () => {
    expect(err(parseFrontmatter(doc('k: !!str v')))[0].message).toMatch(/tags|anchors/i);
  });

  it('key with no space after colon (key:value) is rejected', () => {
    const errs = err(parseFrontmatter(doc('key:value')));
    expect(errs[0].message).toMatch(/expected 'key: value'/);
    expect(errs[0].line).toBe(2);
  });

  it('a bare word (no colon) at root is rejected', () => {
    expect(err(parseFrontmatter(doc('hello')))[0].message).toMatch(/expected 'key: value'/);
  });

  it('duplicate top-level key is rejected', () => {
    const errs = err(parseFrontmatter('---\na: 1\na: 2\n---\nbody'));
    expect(errs[0].message).toMatch(/duplicate key/i);
    expect(errs[0].line).toBe(3);
  });
});

// ===========================================================================
// Multi-error accumulation (best-effort; primary first)
// ===========================================================================

describe('multi-error accumulation', () => {
  it('reports every bad root line, in source order', () => {
    const errs = err(parseFrontmatter('---\nhello\nworld\n---\nbody'));
    expect(errs).toHaveLength(2);
    expect(errs[0].line).toBe(2);
    expect(errs[1].line).toBe(3);
  });

  it('keeps parsing good lines around a bad one but still fails overall', () => {
    const errs = err(parseFrontmatter('---\na: 1\nbad line\nb: 2\n---\nbody'));
    expect(errs.some((e) => e.line === 3)).toBe(true);
  });
});

// ===========================================================================
// Very long lines
// ===========================================================================

describe('very long lines', () => {
  it('a very long unquoted value parses intact', () => {
    const big = 'x'.repeat(100_000);
    expect(fm(parseFrontmatter(doc('k: ' + big))).k).toBe(big);
  });

  it('a very long quoted value parses intact', () => {
    const big = 'y'.repeat(50_000);
    expect(fm(parseFrontmatter(doc('k: "' + big + '"'))).k).toBe(big);
  });

  it('a very long key parses intact', () => {
    const bigKey = 'k'.repeat(10_000);
    expect(fm(parseFrontmatter(doc(bigKey + ': v')))[bigKey]).toBe('v');
  });
});

// ===========================================================================
// SPEC-FAILING tests — written to docs/constraints; src currently disagrees.
// A later fixer should make these pass. Left FAILING on purpose.
// ===========================================================================

describe('spec conformance (currently failing — see spec: markers)', () => {
  it('a root key dedented below the first key must NOT be silently dropped', () => {
    // spec: docs/compiler-design.md §"Frontmatter parsing" + Implementation
    // order §2 — out-of-subset input "must be REJECTED ... never silently
    // half-parsed." Here the first key sets indent=2; a following `b: 2` at
    // indent 0 is inconsistent indentation. src returns ok:true and silently
    // DROPS `b: 2` (result {a:1}), which is a silent half-parse. It must fail
    // (or parse both keys) rather than discard data without an error.
    const r = parseFrontmatter('---\n  a: 1\nb: 2\n---\nbody');
    expect(r.ok).toBe(false);
  });

  it('rejecting a | block scalar should emit ONE precise error, not cascading noise', () => {
    // spec: constraints — errors must be "precise, agent-readable" (one root
    // cause → one error). The implementor's own note flags this wart: rejecting
    // a `|`/`>` block scalar also emits follow-on "unexpected indentation"
    // errors for each body line. The primary (correct) error is first, but the
    // cascade is noise an agent shouldn't have to filter. Expect exactly one.
    const errs = err(parseFrontmatter('---\nk: |\n  line1\n  line2\n---\nbody'));
    expect(errs[0].message).toMatch(/block scalars/i); // primary is correct today
    expect(errs).toHaveLength(1); // FAILS today: cascade adds 2 more
  });
});
