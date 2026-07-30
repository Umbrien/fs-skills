import { describe, expect, it } from 'vitest';
import {
  parseFrontmatter,
  stringifyFrontmatter,
  type Frontmatter,
} from '../src/index.js';

describe('stringifyFrontmatter', () => {
  it('writes deterministically and round-trips every accepted value shape', () => {
    const frontmatter: Frontmatter = {
      records: [
        { z: null, a: 'one' },
        { a: true, z: 2 },
      ],
      scalars: ['x # y', 1.5, false, null],
      text: 'a: b\nc',
      count: 3,
      enabled: true,
      empty: [],
      nothing: null,
    };

    const source = stringifyFrontmatter(frontmatter, '# Body\n');
    expect(source).toBe(`---
"count": 3
"empty": []
"enabled": true
"nothing": null
"records":
  - "a": "one"
    "z": null
  - "a": true
    "z": 2
"scalars": ["x # y", 1.5, false, null]
"text": "a: b\\nc"
---
# Body
`);

    const parsed = parseFrontmatter(source);
    expect(parsed).toEqual({ ok: true, frontmatter, body: '# Body\n' });
  });

  it('rejects values the parser cannot represent', () => {
    expect(() => stringifyFrontmatter({ n: Number.NaN })).toThrow(/unsupported/);
    expect(() => stringifyFrontmatter({ rows: [{}] })).toThrow(/empty object/);
  });
});
