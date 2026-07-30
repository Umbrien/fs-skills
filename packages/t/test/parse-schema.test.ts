import { describe, expect, it } from 'vitest';
import { parseSchemaNode } from '../src/index.js';

describe('parseSchemaNode', () => {
  it('parses a nested simple shape into a safe clone', () => {
    const result = parseSchemaNode({
      required: ['name', 'items'],
      properties: {
        name: { type: 'string' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['count'],
            properties: { count: { type: 'number' } },
          },
        },
      },
    }, { expected: 'shape', simple: true });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.node.required).toEqual(['name', 'items']);
    expect(Object.getPrototypeOf(result.node.properties)).toBeNull();
  });

  it.each([
    [{ properties: { value: { type: 'string', format: 'timestamp' } } }, /timestamp/],
    [{ properties: { value: { type: 'string', enum: ['a'] } } }, /enum/],
    [{ properties: { value: { type: ['string', 'number'] } } }, /union/],
  ])('rejects descriptors outside the simple subset', (node, message) => {
    const result = parseSchemaNode(node, { expected: 'shape', simple: true });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.some((error) => message.test(error.message))).toBe(true);
  });

  it('rejects missing array items and required names absent from properties', () => {
    const result = parseSchemaNode({
      required: ['missing'],
      properties: { values: { type: 'array' } },
    }, { expected: 'shape', simple: true });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map((error) => error.path)).toEqual(
      expect.arrayContaining(['required', 'properties.values.items']),
    );
  });
});
