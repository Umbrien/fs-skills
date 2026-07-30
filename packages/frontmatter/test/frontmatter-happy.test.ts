/**
 * Exhaustive happy-path unit tests for `parseFrontmatter(source)`.
 *
 * Scope (per task): the ACCEPTED subset only —
 *   - flat scalars (string / number / boolean / null, quoted vs unquoted),
 *   - timestamps staying plain strings,
 *   - arrays of scalars (block and flow),
 *   - arrays of objects one level deep (the `destinations` string-or-object case
 *     from docs/skill-state-format.md),
 *   - an empty frontmatter block,
 *   - no frontmatter at all (a normal case, not an error),
 *   - body extraction correctness (verbatim; `---` inside the body is body, not
 *     a delimiter),
 *   - the real `task.md` example from docs/skill-state-format.md §"Example".
 *
 * Behavior under test comes from src/frontmatter.ts plus the subset spec in
 * docs/skill-state-format.md (§2 protocol, §4 embedded DSL, §"Example") and
 * docs/compiler-design.md ("Frontmatter parsing").
 *
 * Where a test is written to the DOCS/constraints against current src behavior
 * it is marked with `// spec: <doc reference>` and left failing for a later
 * fixer. (None in this file: current src matches the docs on the happy path.)
 */

import { describe, it, expect } from 'vitest';
import { parseFrontmatter } from '../src/index.js';
import type { Frontmatter } from '../src/index.js';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** Assert success; return the (non-null) parsed mapping. Fails loudly otherwise. */
function fm(source: string): Frontmatter {
  const r = parseFrontmatter(source);
  if (!r.ok) {
    throw new Error('expected ok, got errors: ' + JSON.stringify(r.errors, null, 2));
  }
  if (r.frontmatter === null) {
    throw new Error('expected a frontmatter mapping, got null (no block)');
  }
  return r.frontmatter;
}

/** Assert success; return the full success result (frontmatter may be null). */
function ok(source: string): { frontmatter: Frontmatter | null; body: string } {
  const r = parseFrontmatter(source);
  if (!r.ok) {
    throw new Error('expected ok, got errors: ' + JSON.stringify(r.errors, null, 2));
  }
  return { frontmatter: r.frontmatter, body: r.body };
}

// ---------------------------------------------------------------------------
// no frontmatter at all — the normal case
// ---------------------------------------------------------------------------

describe('no frontmatter block', () => {
  it('empty string → frontmatter null, body is the empty string', () => {
    const r = ok('');
    expect(r.frontmatter).toBeNull();
    expect(r.body).toBe('');
  });

  it('plain markdown with no leading --- → frontmatter null, body verbatim', () => {
    const src = '# Title\n\nSome body text.\n';
    const r = ok(src);
    expect(r.frontmatter).toBeNull();
    expect(r.body).toBe(src);
  });

  it('leading blank line before --- means it is NOT at document start → no block', () => {
    const src = '\n---\na: 1\n---\n';
    const r = ok(src);
    expect(r.frontmatter).toBeNull();
    expect(r.body).toBe(src);
  });

  it('text before --- means no frontmatter → whole source is body', () => {
    const src = 'intro\n---\na: 1\n---\n';
    const r = ok(src);
    expect(r.frontmatter).toBeNull();
    expect(r.body).toBe(src);
  });

  it('a horizontal rule inside prose is not frontmatter', () => {
    const src = 'para one\n\n---\n\npara two\n';
    const r = ok(src);
    expect(r.frontmatter).toBeNull();
    expect(r.body).toBe(src);
  });
});

// ---------------------------------------------------------------------------
// empty frontmatter block — present but no keys ({} not null)
// ---------------------------------------------------------------------------

describe('empty frontmatter block', () => {
  it('--- immediately followed by --- → {} and empty body', () => {
    const r = ok('---\n---\n');
    expect(r.frontmatter).toEqual({});
    expect(r.body).toBe('');
  });

  it('empty block distinguishes {} (present) from null (absent)', () => {
    const r = parseFrontmatter('---\n---\n');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.frontmatter).not.toBeNull();
    if (r.ok) expect(r.frontmatter).toEqual({});
  });

  it('block containing only blank lines → {}', () => {
    const r = ok('---\n\n\n---\n');
    expect(r.frontmatter).toEqual({});
  });

  it('block containing only comments → {}', () => {
    const r = ok('---\n# just a comment\n# another\n---\n');
    expect(r.frontmatter).toEqual({});
  });

  it('empty block preserves the body after it', () => {
    const r = ok('---\n---\nhello body\n');
    expect(r.frontmatter).toEqual({});
    expect(r.body).toBe('hello body\n');
  });
});

// ---------------------------------------------------------------------------
// flat scalars — strings
// ---------------------------------------------------------------------------

describe('scalars: plain (unquoted) strings', () => {
  it('a bare word is a string', () => {
    expect(fm('---\nname: concise\n---\n')).toEqual({ name: 'concise' });
  });

  it('a multi-word value keeps internal spaces', () => {
    expect(fm('---\ntitle: hello there world\n---\n')).toEqual({
      title: 'hello there world',
    });
  });

  it('leading-zero numbers stay strings', () => {
    expect(fm('---\ncode: 007\n---\n')).toEqual({ code: '007' });
  });

  it('a leading + sign is not a number → string', () => {
    expect(fm('---\nn: +5\n---\n')).toEqual({ n: '+5' });
  });

  it('hex-looking values stay strings', () => {
    expect(fm('---\nn: 0x1F\n---\n')).toEqual({ n: '0x1F' });
  });

  it('YAML-ish booleans outside the subset (yes/no/on/off) stay strings', () => {
    const r = fm('---\na: yes\nb: no\nc: on\nd: off\n---\n');
    expect(r).toEqual({ a: 'yes', b: 'no', c: 'on', d: 'off' });
  });

  it('a value containing a colon (after key split) stays a string', () => {
    expect(fm('---\nratio: 16:9\n---\n')).toEqual({ ratio: '16:9' });
  });

  it('trailing whitespace on a plain value is trimmed', () => {
    expect(fm('---\nk: value   \n---\n')).toEqual({ k: 'value' });
  });
});

describe('scalars: double-quoted strings', () => {
  it('a plain double-quoted string', () => {
    expect(fm('---\nk: "hello"\n---\n')).toEqual({ k: 'hello' });
  });

  it('double quotes preserve a numeric-looking value AS a string', () => {
    expect(fm('---\nk: "42"\n---\n')).toEqual({ k: '42' });
  });

  it('double quotes preserve a boolean-looking value AS a string', () => {
    expect(fm('---\nk: "true"\n---\n')).toEqual({ k: 'true' });
  });

  it('double quotes preserve empty string (not null)', () => {
    expect(fm('---\nk: ""\n---\n')).toEqual({ k: '' });
  });

  it('double quotes allow a leading @ and other specials verbatim', () => {
    expect(fm('---\nk: "@channel"\n---\n')).toEqual({ k: '@channel' });
  });

  it('recognizes standard escape sequences', () => {
    expect(fm('---\nk: "a\\tb\\nc"\n---\n')).toEqual({ k: 'a\tb\nc' });
  });

  it('recognizes an escaped quote inside the string', () => {
    expect(fm('---\nk: "say \\"hi\\""\n---\n')).toEqual({ k: 'say "hi"' });
  });

  it('recognizes a \\uXXXX unicode escape', () => {
    expect(fm('---\nk: "\\u0041"\n---\n')).toEqual({ k: 'A' });
  });

  it('a trailing comment after a double-quoted value is ignored', () => {
    expect(fm('---\nk: "v" # a comment\n---\n')).toEqual({ k: 'v' });
  });
});

describe('scalars: single-quoted strings', () => {
  it('a plain single-quoted string', () => {
    expect(fm("---\nk: 'hello'\n---\n")).toEqual({ k: 'hello' });
  });

  it('single quotes keep a numeric-looking value AS a string', () => {
    expect(fm("---\nk: '42'\n---\n")).toEqual({ k: '42' });
  });

  it('single quotes take backslashes literally (no escapes)', () => {
    expect(fm("---\nk: 'a\\tb'\n---\n")).toEqual({ k: 'a\\tb' });
  });

  it("a doubled '' inside single quotes is an escaped single quote", () => {
    expect(fm("---\nk: 'it''s'\n---\n")).toEqual({ k: "it's" });
  });

  it('single quotes preserve empty string', () => {
    expect(fm("---\nk: ''\n---\n")).toEqual({ k: '' });
  });
});

// ---------------------------------------------------------------------------
// flat scalars — numbers
// ---------------------------------------------------------------------------

describe('scalars: numbers', () => {
  it('a positive integer', () => {
    expect(fm('---\nn: 42\n---\n')).toEqual({ n: 42 });
  });

  it('zero', () => {
    expect(fm('---\nn: 0\n---\n')).toEqual({ n: 0 });
  });

  it('a negative integer', () => {
    expect(fm('---\nn: -7\n---\n')).toEqual({ n: -7 });
  });

  it('a decimal', () => {
    expect(fm('---\nn: 3.14\n---\n')).toEqual({ n: 3.14 });
  });

  it('a negative decimal', () => {
    expect(fm('---\nn: -0.5\n---\n')).toEqual({ n: -0.5 });
  });

  it('scientific notation', () => {
    expect(fm('---\nn: 1e3\n---\n')).toEqual({ n: 1000 });
  });

  it('scientific notation with a signed exponent', () => {
    expect(fm('---\nn: 1.5e-2\n---\n')).toEqual({ n: 0.015 });
  });

  it('the parsed value is a real JS number, not a string', () => {
    const r = fm('---\nn: 42\n---\n');
    expect(typeof r['n']).toBe('number');
  });
});

// ---------------------------------------------------------------------------
// flat scalars — booleans
// ---------------------------------------------------------------------------

describe('scalars: booleans', () => {
  it('lowercase true / false', () => {
    expect(fm('---\na: true\nb: false\n---\n')).toEqual({ a: true, b: false });
  });

  it('capitalized True / False', () => {
    expect(fm('---\na: True\nb: False\n---\n')).toEqual({ a: true, b: false });
  });

  it('uppercase TRUE / FALSE', () => {
    expect(fm('---\na: TRUE\nb: FALSE\n---\n')).toEqual({ a: true, b: false });
  });

  it('the parsed value is a real JS boolean', () => {
    const r = fm('---\na: true\n---\n');
    expect(typeof r['a']).toBe('boolean');
  });
});

// ---------------------------------------------------------------------------
// flat scalars — null
// ---------------------------------------------------------------------------

describe('scalars: null', () => {
  it('an empty value (key: with nothing) is null', () => {
    expect(fm('---\nk:\n---\n')).toEqual({ k: null });
  });

  it('the literal null', () => {
    expect(fm('---\nk: null\n---\n')).toEqual({ k: null });
  });

  it('capitalized Null and uppercase NULL', () => {
    expect(fm('---\na: Null\nb: NULL\n---\n')).toEqual({ a: null, b: null });
  });

  it('the tilde ~ is null', () => {
    expect(fm('---\nk: ~\n---\n')).toEqual({ k: null });
  });

  it('the parsed value is JS null (not the string "null")', () => {
    const r = fm('---\nk: null\n---\n');
    expect(r['k']).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// timestamps stay plain strings (validation of shape is @skill-state/t's job)
// ---------------------------------------------------------------------------

describe('timestamps stay plain strings', () => {
  it('the protocol dashed instance-key form stays a string', () => {
    // docs/skill-state-format.md §2: keys are UTC "2026-07-06T12-34-56Z".
    expect(fm('---\nt: 2026-07-06T12-34-56Z\n---\n')).toEqual({
      t: '2026-07-06T12-34-56Z',
    });
  });

  it('an ISO-8601 timestamp with colons stays a string', () => {
    expect(fm('---\nt: 2026-07-12T10:30:00Z\n---\n')).toEqual({
      t: '2026-07-12T10:30:00Z',
    });
  });

  it('a plain date stays a string', () => {
    expect(fm('---\nd: 2026-07-12\n---\n')).toEqual({ d: '2026-07-12' });
  });

  it('a timestamp value is typed as string', () => {
    const r = fm('---\nt: 2026-07-12T10:30:00Z\n---\n');
    expect(typeof r['t']).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// multiple flat entries together
// ---------------------------------------------------------------------------

describe('multiple flat entries', () => {
  it('mixed scalar types in one mapping', () => {
    const src =
      '---\n' +
      'name: My Chat\n' +
      'count: 42\n' +
      'active: true\n' +
      'note:\n' +
      'label: "007"\n' +
      '---\n';
    expect(fm(src)).toEqual({
      name: 'My Chat',
      count: 42,
      active: true,
      note: null,
      label: '007',
    });
  });

  it('full-line comments and blank lines between entries are ignored', () => {
    const src =
      '---\n' +
      '# leading comment\n' +
      'a: 1\n' +
      '\n' +
      '# mid comment\n' +
      'b: 2\n' +
      '---\n';
    expect(fm(src)).toEqual({ a: 1, b: 2 });
  });

  it('trailing comments on scalar lines are stripped', () => {
    const src = '---\na: 1 # one\nb: hello # greeting\n---\n';
    expect(fm(src)).toEqual({ a: 1, b: 'hello' });
  });
});

// ---------------------------------------------------------------------------
// keys — plain and quoted
// ---------------------------------------------------------------------------

describe('keys', () => {
  it('a double-quoted key is unquoted to its string name', () => {
    expect(fm('---\n"my key": 1\n---\n')).toEqual({ 'my key': 1 });
  });

  it('a single-quoted key is unquoted to its string name', () => {
    expect(fm("---\n'my key': 1\n---\n")).toEqual({ 'my key': 1 });
  });

  it('a plain key with dots/dashes (reverse-DNS-ish) is preserved', () => {
    expect(fm('---\norg.lambdasoft.k: v\n---\n')).toEqual({
      'org.lambdasoft.k': 'v',
    });
  });
});

// ---------------------------------------------------------------------------
// arrays of scalars — block sequences
// ---------------------------------------------------------------------------

describe('arrays of scalars: block sequence', () => {
  it('a list of string items', () => {
    const src = '---\nitems:\n  - one\n  - two\n  - three\n---\n';
    expect(fm(src)).toEqual({ items: ['one', 'two', 'three'] });
  });

  it('a list of numbers keeps them as numbers', () => {
    const src = '---\nnums:\n  - 1\n  - 2\n  - 3\n---\n';
    expect(fm(src)).toEqual({ nums: [1, 2, 3] });
  });

  it('a list of mixed scalar types', () => {
    const src = '---\nxs:\n  - 1\n  - true\n  - hello\n  - null\n---\n';
    expect(fm(src)).toEqual({ xs: [1, true, 'hello', null] });
  });

  it('a list of quoted items preserves their string types', () => {
    const src = '---\nxs:\n  - "42"\n  - \'true\'\n---\n';
    expect(fm(src)).toEqual({ xs: ['42', 'true'] });
  });

  it('quoted list items may contain leading @ specials', () => {
    const src = '---\ndest:\n  - "@alpha"\n  - "@beta"\n---\n';
    expect(fm(src)).toEqual({ dest: ['@alpha', '@beta'] });
  });

  it('a list followed by a subsequent flat key', () => {
    const src = '---\nitems:\n  - a\n  - b\nafter: done\n---\n';
    expect(fm(src)).toEqual({ items: ['a', 'b'], after: 'done' });
  });
});

// ---------------------------------------------------------------------------
// arrays of scalars — flow sequences
// ---------------------------------------------------------------------------

describe('arrays of scalars: flow sequence', () => {
  it('an inline list of strings', () => {
    expect(fm('---\nxs: [a, b, c]\n---\n')).toEqual({ xs: ['a', 'b', 'c'] });
  });

  it('an inline list of numbers', () => {
    expect(fm('---\nxs: [1, 2, 3]\n---\n')).toEqual({ xs: [1, 2, 3] });
  });

  it('an empty flow sequence is an empty array', () => {
    // docs/skill-state-format.md §"Example": destinations is [] until approval.
    expect(fm('---\ndestinations: []\n---\n')).toEqual({ destinations: [] });
  });

  it('a flow sequence with quoted items keeps their string types', () => {
    expect(fm('---\nxs: ["1", "2"]\n---\n')).toEqual({ xs: ['1', '2'] });
  });

  it('a flow sequence of mixed scalar types', () => {
    expect(fm('---\nxs: [1, true, hi, null]\n---\n')).toEqual({
      xs: [1, true, 'hi', null],
    });
  });

  it('flow items tolerate surrounding whitespace', () => {
    expect(fm('---\nxs: [  a ,  b  , c ]\n---\n')).toEqual({ xs: ['a', 'b', 'c'] });
  });

  it('a single-element flow sequence', () => {
    expect(fm('---\nxs: [only]\n---\n')).toEqual({ xs: ['only'] });
  });

  it('a trailing comment after a flow sequence is ignored', () => {
    expect(fm('---\nxs: [a, b] # note\n---\n')).toEqual({ xs: ['a', 'b'] });
  });
});

// ---------------------------------------------------------------------------
// arrays of objects one level deep — the destinations string-or-object case
// ---------------------------------------------------------------------------

describe('arrays of one-level objects', () => {
  it('a list of single-field objects (first field on the dash line)', () => {
    const src = '---\nitems:\n  - id: a\n  - id: b\n---\n';
    expect(fm(src)).toEqual({ items: [{ id: 'a' }, { id: 'b' }] });
  });

  it('objects with multiple aligned continuation fields', () => {
    const src =
      '---\n' +
      'dests:\n' +
      '  - platform: telegram\n' +
      '    id: "-100999"\n' +
      '  - platform: slack\n' +
      '    id: C123\n' +
      '---\n';
    expect(fm(src)).toEqual({
      dests: [
        { platform: 'telegram', id: '-100999' },
        { platform: 'slack', id: 'C123' },
      ],
    });
  });

  it('object field values keep scalar typing (number / bool / null)', () => {
    const src =
      '---\n' +
      'rows:\n' +
      '  - n: 1\n' +
      '    ok: true\n' +
      '    note:\n' +
      '---\n';
    expect(fm(src)).toEqual({ rows: [{ n: 1, ok: true, note: null }] });
  });

  it('destinations mixing bare strings AND objects (string-or-object)', () => {
    // docs/skill-state-format.md §"Example": destinations = union(string, object).
    const src =
      '---\n' +
      'destinations:\n' +
      '  - "@somechannel"\n' +
      '  - platform: telegram\n' +
      '    id: "-100999"\n' +
      '---\n';
    expect(fm(src)).toEqual({
      destinations: ['@somechannel', { platform: 'telegram', id: '-100999' }],
    });
  });
});

// ---------------------------------------------------------------------------
// body extraction — verbatim, --- inside body not a delimiter
// ---------------------------------------------------------------------------

describe('body extraction', () => {
  it('body is everything after the closing delimiter, verbatim', () => {
    const r = ok('---\na: 1\n---\n# Heading\n\ntext\n');
    expect(r.frontmatter).toEqual({ a: 1 });
    expect(r.body).toBe('# Heading\n\ntext\n');
  });

  it('a --- inside the body is NOT treated as a second delimiter', () => {
    const src = '---\na: 1\n---\nline1\n---\nline2\n';
    const r = ok(src);
    expect(r.frontmatter).toEqual({ a: 1 });
    expect(r.body).toBe('line1\n---\nline2\n');
  });

  it('body preserves leading and trailing blank lines exactly', () => {
    const src = '---\na: 1\n---\n\n\nmid\n\n';
    const r = ok(src);
    expect(r.body).toBe('\n\nmid\n\n');
  });

  it('closing delimiter at EOF with no trailing newline → empty body', () => {
    const r = ok('---\na: 1\n---');
    expect(r.frontmatter).toEqual({ a: 1 });
    expect(r.body).toBe('');
  });

  it('body is preserved when there is no trailing newline on the last line', () => {
    const r = ok('---\na: 1\n---\nno newline here');
    expect(r.body).toBe('no newline here');
  });

  it('body may itself contain YAML-looking content untouched', () => {
    const src = '---\na: 1\n---\nb: not parsed\n- also not parsed\n';
    const r = ok(src);
    expect(r.frontmatter).toEqual({ a: 1 });
    expect(r.body).toBe('b: not parsed\n- also not parsed\n');
  });

  it('CRLF line endings around the delimiters are handled', () => {
    const r = ok('---\r\na: 1\r\n---\r\nbody\r\n');
    expect(r.frontmatter).toEqual({ a: 1 });
    expect(r.body).toBe('body\r\n');
  });

  it('a BOM before the opening --- is tolerated', () => {
    const r = ok('﻿---\na: 1\n---\nbody\n');
    expect(r.frontmatter).toEqual({ a: 1 });
    expect(r.body).toBe('body\n');
  });

  it('trailing spaces on the opening/closing --- lines are tolerated', () => {
    const r = ok('---  \na: 1\n---  \nbody\n');
    expect(r.frontmatter).toEqual({ a: 1 });
    expect(r.body).toBe('body\n');
  });
});

// ---------------------------------------------------------------------------
// the real task.md example from docs/skill-state-format.md
// ---------------------------------------------------------------------------

describe('the real task.md example (docs/skill-state-format.md §Example)', () => {
  const taskMd =
    '---\n' +
    'chatName: "My Chat"\n' +
    'chatId: "-100123456789"\n' +
    'personality: concise\n' +
    'messageCount: 42\n' +
    'createdAt: 2026-07-12T10-30-00Z\n' +
    'destinations:\n' +
    '  - "@somechannel"\n' +
    '  - platform: telegram\n' +
    '    id: "-100999"\n' +
    '---\n' +
    "User's original prompt: summarize the last day.\n";

  it('parses all declared frontmatter fields with correct types', () => {
    expect(fm(taskMd)).toEqual({
      chatName: 'My Chat',
      chatId: '-100123456789',
      personality: 'concise',
      messageCount: 42,
      createdAt: '2026-07-12T10-30-00Z',
      destinations: ['@somechannel', { platform: 'telegram', id: '-100999' }],
    });
  });

  it('keeps the body (the seed prompt) verbatim', () => {
    const r = ok(taskMd);
    expect(r.body).toBe("User's original prompt: summarize the last day.\n");
  });

  it('messageCount is a number and createdAt is a string', () => {
    const r = fm(taskMd);
    expect(typeof r['messageCount']).toBe('number');
    expect(typeof r['createdAt']).toBe('string');
  });

  it('destinations is the string-or-object array', () => {
    const r = fm(taskMd);
    const dests = r['destinations'];
    expect(Array.isArray(dests)).toBe(true);
    expect((dests as unknown[])[0]).toBe('@somechannel');
    expect((dests as unknown[])[1]).toEqual({ platform: 'telegram', id: '-100999' });
  });

  it('the whole result is JSON-serializable (round-trips through JSON)', () => {
    const r = fm(taskMd);
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
});
