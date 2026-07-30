/**
 * Browser-safe frontmatter parser for a closed, JSON-compatible subset.
 *
 * Hand-rolled, zero-dependency, browser-safe (no `node:*`, no I/O). Input is a
 * markdown *source string*; output is a plain, JSON-serializable object plus the
 * remaining body.
 *
 * This deliberately parses only the closed subset the format allows — it is NOT
 * a general YAML parser. Anything outside the subset is *rejected* with a
 * precise, agent-readable error (line number, what is wrong, how to fix it),
 * never silently half-parsed. The accepted subset is:
 *
 *   - a mapping (`key: value`) at the document root, flat keys only;
 *   - scalar values: strings (plain / "double" / 'single' quoted), numbers,
 *     booleans, null (`null` / `~` / empty);
 *   - block sequences (`- item`) and inline flow sequences (`[a, b]`) whose
 *     items are scalars, or one-level objects (`- k: v` + aligned `k2: v2`);
 *   - full-line (`# ...`) and trailing (` # ...`) comments.
 *
 * Explicitly rejected (outside the subset): nested mappings beyond the single
 * level allowed inside sequence items, inline flow mappings (`{ }`), multiline
 * block scalars (`|`, `>`), anchors/aliases/tags (`&`, `*`, `!`), and tabs used
 * for indentation.
 *
 * Application-specific type/shape validation (timestamp formats, enums, etc.)
 * is deliberately left to consumers. Quoted strings stay strings;
 * timestamp-looking values stay plain strings.
 */

/** A JSON scalar in the subset. */
export type FrontmatterScalar = string | number | boolean | null;

/** A one-level object: sequence-item objects whose values are all scalars. */
export type FrontmatterObject = { [key: string]: FrontmatterScalar };

/** A sequence item: a scalar or a one-level object. */
export type FrontmatterArrayItem = FrontmatterScalar | FrontmatterObject;

/** A top-level frontmatter value. */
export type FrontmatterValue = FrontmatterScalar | FrontmatterArrayItem[];

/** The parsed frontmatter mapping. */
export type Frontmatter = { [key: string]: FrontmatterValue };

/** A single, agent-readable problem with the frontmatter. */
export interface FrontmatterError {
  /** 1-based line number in the *source* document. */
  line: number;
  /** What is wrong. */
  message: string;
  /** What would fix it. */
  fix: string;
}

/**
 * Result of {@link parseFrontmatter}. Discriminated on `ok` — readers validate
 * junk on read and degrade locally, so failure is data, not an exception.
 *
 * On success, `frontmatter` is `null` when the document has no frontmatter block
 * at all (a normal case), or the parsed mapping (possibly `{}`) when it does.
 * `body` is everything after the closing `---` delimiter (verbatim; when there
 * is no frontmatter it is the whole source).
 */
export type FrontmatterResult =
  | { ok: true; frontmatter: Frontmatter | null; body: string }
  | { ok: false; errors: FrontmatterError[] };

/**
 * Serialize frontmatter and a body as a complete Markdown document.
 *
 * Keys are sorted so equivalent mappings serialize identically. Values outside
 * the parser's accepted subset throw a TypeError instead of producing a
 * document the parser cannot read back.
 */
export function stringifyFrontmatter(
  frontmatter: Frontmatter,
  body = '',
): string {
  const lines: string[] = [];
  for (const key of sortedKeys(frontmatter, 'frontmatter')) {
    const value = frontmatter[key];
    const name = scalarString(key);
    if (!Array.isArray(value)) {
      lines.push(`${name}: ${scalarString(value)}`);
    } else if (value.length === 0 || value.every(isScalar)) {
      lines.push(`${name}: [${value.map(scalarString).join(', ')}]`);
    } else {
      lines.push(`${name}:`);
      for (const item of value) {
        if (isScalar(item)) {
          lines.push(`  - ${scalarString(item)}`);
          continue;
        }
        const keys = sortedKeys(item, `array item under ${key}`);
        if (keys.length === 0) {
          throw new TypeError(`array item under '${key}' must not be an empty object`);
        }
        lines.push(`  - ${scalarString(keys[0]!)}: ${scalarString(item[keys[0]!]!)}`);
        for (const itemKey of keys.slice(1)) {
          lines.push(`    ${scalarString(itemKey)}: ${scalarString(item[itemKey]!)}`);
        }
      }
    }
  }
  return `---\n${lines.length === 0 ? '' : `${lines.join('\n')}\n`}---\n${body}`;
}

function isScalar(value: unknown): value is FrontmatterScalar {
  return value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value));
}

function scalarString(value: unknown): string {
  if (!isScalar(value)) {
    throw new TypeError(`unsupported frontmatter scalar: ${String(value)}`);
  }
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

function sortedKeys(value: unknown, location: string): string[] {
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    throw new TypeError(`${location} must be a plain object`);
  }
  const keys = Object.keys(value);
  if (keys.includes('__proto__')) {
    throw new TypeError(`'__proto__' is not allowed as a key in ${location}`);
  }
  return keys.sort();
}

interface Line {
  /** 1-based source line number. */
  num: number;
  /** Count of leading spaces (indentation). */
  indent: number;
  /** Content after indentation, with trailing whitespace trimmed. */
  text: string;
}

/** Opening delimiter: `---` (optional BOM) at the very start of the document. */
const OPEN_RE = /^\uFEFF?---[ \t]*(?:\r?\n|$)/;
/** Closing delimiter: a line that is exactly `---`. */
const CLOSE_RE = /^---[ \t]*(?:\r?\n|$)/m;

/**
 * Key line: `key: value`, `key:` (empty), or quoted `"key": value`. The key is
 * everything up to the first `: ` (colon then whitespace) or a trailing colon.
 */
const KEY_RE =
  /^(?<k>"(?:[^"\\]|\\.)*"|'(?:''|[^'])*'|[^:#][^:]*?)\s*:(?:[ \t]+(?<r>.*))?$/;

/** Strict decimal number (no leading zeros, no `+`, no hex/octal). */
const NUMBER_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/**
 * Parse the frontmatter block (if any) at the start of a markdown source string.
 */
export function parseFrontmatter(source: string): FrontmatterResult {
  const open = OPEN_RE.exec(source);
  if (open === null) {
    // No leading `---` — no frontmatter. Not an error.
    return { ok: true, frontmatter: null, body: source };
  }

  const afterOpen = source.slice(open[0].length);
  const close = CLOSE_RE.exec(afterOpen);
  if (close === null) {
    return {
      ok: false,
      errors: [
        {
          line: 1,
          message: "unterminated frontmatter: no closing '---' delimiter found",
          fix: "add a line containing exactly '---' to close the frontmatter block",
        },
      ],
    };
  }

  const block = afterOpen.slice(0, close.index);
  const body = afterOpen.slice(close.index + close[0].length);

  // The opening delimiter is line 1; block content therefore starts on line 2.
  const parser = new Parser(block, 2);
  const frontmatter = parser.parse();

  if (parser.errors.length > 0) {
    return { ok: false, errors: parser.errors };
  }
  return { ok: true, frontmatter, body };
}

class Parser {
  readonly errors: FrontmatterError[] = [];
  private readonly sig: Line[] = [];
  private pos = 0;

  constructor(block: string, baseLine: number) {
    const rawLines = block.split('\n');
    for (let i = 0; i < rawLines.length; i++) {
      const num = baseLine + i;
      let raw = rawLines[i] ?? '';
      if (raw.endsWith('\r')) raw = raw.slice(0, -1);
      if (raw.trim() === '') continue; // blank line

      const lead = /^[ \t]*/.exec(raw)?.[0] ?? '';
      if (lead.includes('\t')) {
        this.error(
          num,
          'tabs are not allowed for indentation',
          'indent with spaces instead of tabs',
        );
      }
      // Count only leading spaces for indent; tabs (already flagged) count 0.
      let indent = 0;
      for (const ch of lead) if (ch === ' ') indent++;

      const text = raw.slice(lead.length).replace(/\s+$/, '');
      if (text.startsWith('#')) continue; // full-line comment
      this.sig.push({ num, indent, text });
    }
  }

  parse(): Frontmatter {
    const first = this.sig[this.pos];
    if (first === undefined) return {}; // empty frontmatter block
    if (first.text.startsWith('-')) {
      this.error(
        first.num,
        'frontmatter root must be a mapping, not a sequence',
        "use 'key: value' entries at the top level",
      );
      return {};
    }
    const obj = this.parseMapping(first.indent);
    // Any line left unconsumed at the root is dedented below the first key's
    // indentation — inconsistent indentation that would otherwise be silently
    // dropped. Reject it rather than half-parse.
    const leftover = this.sig[this.pos];
    if (leftover !== undefined) {
      this.error(
        leftover.num,
        'inconsistent indentation: this line is dedented below the first top-level key',
        'align all top-level keys to the same indentation',
      );
    }
    return obj;
  }

  private parseMapping(indent: number): Frontmatter {
    const obj: Frontmatter = {};
    while (this.pos < this.sig.length) {
      const l = this.sig[this.pos];
      if (l === undefined) break;
      if (l.indent < indent) break;
      if (l.indent > indent) {
        this.error(
          l.num,
          'unexpected indentation',
          'align this line with its sibling keys',
        );
        this.pos++;
        continue;
      }
      if (l.text.startsWith('-')) {
        this.error(
          l.num,
          'unexpected sequence item where a mapping key was expected',
          "indent the list under a key, or use 'key: value'",
        );
        this.pos++;
        continue;
      }
      const m = KEY_RE.exec(l.text);
      if (m === null || m.groups === undefined) {
        this.error(
          l.num,
          `expected 'key: value', got: ${l.text}`,
          "a key must be followed by ': ' (colon then a space) or end with ':'",
        );
        this.pos++;
        continue;
      }
      this.pos++;
      const key = this.keyName(m.groups['k'] ?? '', l);
      const rhs = m.groups['r'];
      // Parse (and consume) the RHS even for a forbidden key so its indented
      // block doesn't cascade into follow-on "unexpected indentation" errors.
      const value = this.parseRhs(rhs, l, indent);
      if (key === '__proto__') {
        this.error(
          l.num,
          "'__proto__' is not allowed as a key",
          "rename the key; '__proto__' would corrupt the object's prototype",
        );
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        this.error(l.num, `duplicate key '${key}'`, 'remove or rename the duplicate key');
      }
      obj[key] = value;
    }
    return obj;
  }

  /** Parse the value after `key:` on the same line, or the block below it. */
  private parseRhs(
    rhs: string | undefined,
    line: Line,
    parentIndent: number,
  ): FrontmatterValue {
    if (rhs === undefined || rhs.trim() === '' || rhs.trim().startsWith('#')) {
      return this.parseBlockValueOrNull(parentIndent);
    }
    const c = rhs[0];
    if (c === '|' || c === '>') {
      this.error(
        line.num,
        'multiline block scalars (| and >) are not supported',
        'put the value inline on one line, or as a quoted string',
      );
      // Consume the indented body so its lines don't cascade into follow-on
      // "unexpected indentation" errors — one root cause, one error.
      this.skipBlock(parentIndent + 1);
      return null;
    }
    if (c === '&' || c === '*' || c === '!') {
      this.error(
        line.num,
        'anchors, aliases, and tags (&, *, !) are not supported',
        'inline the concrete value',
      );
      return null;
    }
    if (c === '{') {
      this.error(
        line.num,
        'inline flow mappings ({ }) are not supported',
        'use flat top-level keys; nested mappings are outside the subset',
      );
      return null;
    }
    if (c === '[') {
      return this.parseFlowSequence(rhs, line);
    }
    return this.parseScalar(rhs, line);
  }

  /** After an empty `key:`, the value is an indented block sequence, or null. */
  private parseBlockValueOrNull(parentIndent: number): FrontmatterValue {
    const child = this.sig[this.pos];
    if (child !== undefined && child.indent > parentIndent) {
      if (child.text.startsWith('-')) {
        return this.parseBlockSequence(child.indent);
      }
      this.error(
        child.num,
        'nested mappings are not supported',
        'only flat scalars and arrays (of scalars or one-level objects) are allowed',
      );
      this.skipBlock(child.indent);
      return null;
    }
    return null;
  }

  private parseBlockSequence(indent: number): FrontmatterArrayItem[] {
    const arr: FrontmatterArrayItem[] = [];
    while (this.pos < this.sig.length) {
      const l = this.sig[this.pos];
      if (l === undefined) break;
      if (l.indent < indent) break;
      if (l.indent > indent) {
        this.error(
          l.num,
          'unexpected indentation in list',
          "align '- ' items to the same column",
        );
        this.pos++;
        continue;
      }
      if (!l.text.startsWith('-')) break; // sequence ended
      arr.push(this.parseSeqItem(l, indent));
    }
    return arr;
  }

  private parseSeqItem(l: Line, seqIndent: number): FrontmatterArrayItem {
    this.pos++; // consume the '-' line
    const afterDash = l.text.slice(1);

    if (afterDash === '') {
      // Bare '-' followed by an indented block: the multi-line item form.
      const next = this.sig[this.pos];
      if (next !== undefined && next.indent > seqIndent) {
        this.error(
          next.num,
          'multi-line list items are not supported in this form',
          "put the first field on the same line as the dash, e.g. '- key: value'",
        );
        this.skipBlock(next.indent);
        return null;
      }
      return null; // '-' alone → null item
    }

    if (afterDash[0] !== ' ' && afterDash[0] !== '\t') {
      this.error(
        l.num,
        "missing space after '-'",
        "write '- value' with a space after the dash",
      );
      return null;
    }

    const innerLead = /^[ \t]*/.exec(afterDash)?.[0] ?? '';
    const innerText = afterDash.slice(innerLead.length);
    const innerCol = seqIndent + 1 + innerLead.length;

    // Reject out-of-subset item forms *before* trying KEY_RE: an inline flow
    // mapping like `{b: 1}` would otherwise match KEY_RE (key `{b`) and be
    // silently half-parsed into a bogus object.
    const c = innerText[0];
    if (c === '[' || c === '{') {
      this.error(
        l.num,
        'nested collections inside a list item are not supported',
        "list items must be scalars or one-level 'key: value' objects",
      );
      return null;
    }
    if (c === '|' || c === '>' || c === '&' || c === '*' || c === '!') {
      this.error(
        l.num,
        'block scalars, anchors, aliases, and tags are not supported in list items',
        'use a plain or quoted scalar',
      );
      return null;
    }
    // A leading `- ` (dash + space) or a bare `-` starts a nested sequence,
    // which the subset forbids. Distinguish it from a negative number like
    // `-5`, whose second char is a digit, not a space.
    if (c === '-' && (innerText.length === 1 || innerText[1] === ' ' || innerText[1] === '\t')) {
      this.error(
        l.num,
        'nested collections inside a list item are not supported',
        "list items must be scalars or one-level 'key: value' objects",
      );
      return null;
    }

    const m = KEY_RE.exec(innerText);
    if (m !== null && m.groups !== undefined) {
      return this.parseInlineObject(m, l, innerCol);
    }

    return this.parseScalar(innerText, l);
  }

  private parseInlineObject(
    firstMatch: RegExpExecArray,
    dashLine: Line,
    innerCol: number,
  ): FrontmatterObject {
    const groups = firstMatch.groups ?? {};
    const o: FrontmatterObject = {};
    this.addObjectEntry(o, groups['k'] ?? '', groups['r'], dashLine, innerCol);

    // Continuation fields aligned under the first field.
    while (this.pos < this.sig.length) {
      const cl = this.sig[this.pos];
      if (cl === undefined) break;
      if (cl.indent !== innerCol || cl.text.startsWith('-')) break;
      const m = KEY_RE.exec(cl.text);
      if (m === null || m.groups === undefined) {
        this.error(
          cl.num,
          "expected 'key: value' in list-item object",
          'align object fields directly under the first field',
        );
        this.pos++;
        continue;
      }
      this.pos++;
      this.addObjectEntry(o, m.groups['k'] ?? '', m.groups['r'], cl, innerCol);
    }
    return o;
  }

  private addObjectEntry(
    o: FrontmatterObject,
    keyToken: string,
    rhs: string | undefined,
    line: Line,
    innerCol: number,
  ): void {
    const key = this.keyName(keyToken, line);
    const forbidden = key === '__proto__';
    if (forbidden) {
      this.error(
        line.num,
        "'__proto__' is not allowed as a key in a list-item object",
        "rename the key; '__proto__' would corrupt the object's prototype",
      );
    } else if (Object.prototype.hasOwnProperty.call(o, key)) {
      this.error(
        line.num,
        `duplicate key '${key}' in list-item object`,
        'remove or rename the duplicate key',
      );
    }
    if (rhs === undefined || rhs.trim() === '' || rhs.trim().startsWith('#')) {
      const next = this.sig[this.pos];
      if (next !== undefined && next.indent > innerCol) {
        this.error(
          next.num,
          'nested value inside a list-item object is not supported',
          'list-item objects may contain only flat scalar fields',
        );
        this.skipBlock(next.indent);
      }
      if (!forbidden) o[key] = null;
      return;
    }
    const c = rhs[0];
    if (c === '[' || c === '{' || c === '|' || c === '>' || c === '&' || c === '*' || c === '!') {
      this.error(
        line.num,
        `unsupported value for '${key}' in list-item object`,
        'list-item object values must be flat scalars',
      );
      if (!forbidden) o[key] = null;
      return;
    }
    if (!forbidden) o[key] = this.parseScalar(rhs, line);
  }

  private parseFlowSequence(rhs: string, line: Line): FrontmatterScalar[] {
    const raw: string[] = [];
    let cur = '';
    let inD = false;
    let inS = false;
    let closed = false;
    let i = 1; // skip '['
    for (; i < rhs.length; i++) {
      const ch = rhs[i];
      if (inD) {
        cur += ch;
        if (ch === '\\' && i + 1 < rhs.length) {
          cur += rhs[i + 1];
          i++;
        } else if (ch === '"') {
          inD = false;
        }
        continue;
      }
      if (inS) {
        cur += ch;
        if (ch === "'") {
          if (rhs[i + 1] === "'") {
            cur += "'";
            i++;
          } else {
            inS = false;
          }
        }
        continue;
      }
      if (ch === '"') {
        inD = true;
        cur += ch;
        continue;
      }
      if (ch === "'") {
        inS = true;
        cur += ch;
        continue;
      }
      if (ch === '[' || ch === '{') {
        this.error(
          line.num,
          'nested collections inside a flow sequence are not supported',
          'use a flat list of scalars',
        );
        return [];
      }
      if (ch === ']') {
        closed = true;
        i++;
        break;
      }
      if (ch === ',') {
        raw.push(cur);
        cur = '';
        continue;
      }
      cur += ch;
    }

    if (!closed) {
      this.error(
        line.num,
        "unterminated flow sequence (missing ']')",
        "close the list with ']'",
      );
    } else {
      const tail = rhs.slice(i).trim();
      if (tail !== '' && !tail.startsWith('#')) {
        this.error(
          line.num,
          "unexpected content after ']'",
          'remove trailing characters after the list',
        );
      }
    }
    if (cur.trim() !== '') raw.push(cur);

    // A flow element carrying a `: ` (colon-space) or a trailing `:` is a
    // mapping (`[a: 1]` is a sequence containing the mapping {a: 1}), which is
    // outside the subset — flow items must be scalars. Reject rather than
    // half-parse it into a bogus string. Colons inside quotes, or ones not
    // followed by whitespace (e.g. `http://x`), are not mapping indicators.
    for (const el of raw) {
      if (this.flowElementIsMapping(el.trim())) {
        this.error(
          line.num,
          'mappings inside a flow sequence are not supported',
          'flow-sequence items must be scalars; use a flat list of scalars',
        );
        return [];
      }
    }

    return raw.map((el) => this.parseScalar(el.trim(), line));
  }

  /** True if a flow-sequence element is a mapping (`k: v` / trailing `k:`). */
  private flowElementIsMapping(el: string): boolean {
    let inD = false;
    let inS = false;
    for (let i = 0; i < el.length; i++) {
      const ch = el[i];
      if (inD) {
        if (ch === '\\') i++;
        else if (ch === '"') inD = false;
        continue;
      }
      if (inS) {
        if (ch === "'") {
          if (el[i + 1] === "'") i++;
          else inS = false;
        }
        continue;
      }
      if (ch === '"') {
        inD = true;
        continue;
      }
      if (ch === "'") {
        inS = true;
        continue;
      }
      if (ch === ':' && (i + 1 >= el.length || el[i + 1] === ' ' || el[i + 1] === '\t')) {
        return true;
      }
    }
    return false;
  }

  private parseScalar(raw: string, line: Line): FrontmatterScalar {
    if (raw === '') return null;
    const c = raw[0];
    if (c === '"') return this.parseDoubleQuoted(raw, line);
    if (c === "'") return this.parseSingleQuoted(raw, line);

    const commentAt = /\s#/.exec(raw);
    const val = (commentAt ? raw.slice(0, commentAt.index) : raw).replace(/\s+$/, '');

    if (val === '' || val === 'null' || val === 'Null' || val === 'NULL' || val === '~') {
      return null;
    }
    if (val === 'true' || val === 'True' || val === 'TRUE') return true;
    if (val === 'false' || val === 'False' || val === 'FALSE') return false;
    if (NUMBER_RE.test(val)) return Number(val);
    return val;
  }

  private parseDoubleQuoted(raw: string, line: Line): string {
    let s = '';
    let i = 1;
    for (; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '\\') {
        const n = raw[i + 1];
        i++;
        switch (n) {
          case 'n': s += '\n'; break;
          case 't': s += '\t'; break;
          case 'r': s += '\r'; break;
          case '"': s += '"'; break;
          case '\\': s += '\\'; break;
          case '/': s += '/'; break;
          case '0': s += '\0'; break;
          case 'b': s += '\b'; break;
          case 'f': s += '\f'; break;
          case 'u': {
            const hex = raw.slice(i + 1, i + 5);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              s += String.fromCharCode(parseInt(hex, 16));
              i += 4;
            } else {
              this.error(
                line.num,
                'invalid \\u escape in double-quoted string',
                'use \\uXXXX with exactly four hex digits',
              );
            }
            break;
          }
          default:
            // Lenient: unknown escape → keep the escaped character literally.
            if (n !== undefined) s += n;
        }
        continue;
      }
      if (ch === '"') {
        const tail = raw.slice(i + 1).trim();
        if (tail !== '' && !tail.startsWith('#')) {
          this.error(
            line.num,
            'unexpected content after closing double quote',
            'remove characters after the closing quote (or start a # comment)',
          );
        }
        return s;
      }
      s += ch;
    }
    this.error(
      line.num,
      'unterminated double-quoted string',
      'add a closing double quote (")',
    );
    return s;
  }

  private parseSingleQuoted(raw: string, line: Line): string {
    let s = '';
    let i = 1;
    for (; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === "'") {
        if (raw[i + 1] === "'") {
          s += "'";
          i++;
          continue;
        }
        const tail = raw.slice(i + 1).trim();
        if (tail !== '' && !tail.startsWith('#')) {
          this.error(
            line.num,
            'unexpected content after closing single quote',
            'remove characters after the closing quote (or start a # comment)',
          );
        }
        return s;
      }
      s += ch;
    }
    this.error(
      line.num,
      'unterminated single-quoted string',
      "add a closing single quote (')",
    );
    return s;
  }

  /** Resolve a key token to its string name (unquoting quoted keys). */
  private keyName(token: string, line: Line): string {
    const t = token.trim();
    if (t.startsWith('"')) return this.parseDoubleQuoted(t, line);
    if (t.startsWith("'")) return this.parseSingleQuoted(t, line);
    return t;
  }

  /** Consume all following lines indented at or beyond `indent` (skip a block). */
  private skipBlock(indent: number): void {
    while (this.pos < this.sig.length) {
      const l = this.sig[this.pos];
      if (l === undefined || l.indent < indent) break;
      this.pos++;
    }
  }

  private error(line: number, message: string, fix: string): void {
    this.errors.push({ line, message, fix });
  }
}
