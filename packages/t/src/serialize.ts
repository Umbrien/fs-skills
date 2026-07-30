/**
 * Serialization: descriptor|shape <-> the JSON-Schema-ish lock dialect.
 *
 * Round-trip law: `deserialize(serialize(d))` is semantically equal to `d`.
 * (Optionality is only representable inside a shape's `required` list; a bare
 * optional descriptor with no enclosing shape has nowhere to record its flag —
 * see the package README / note.)
 */

import {
  isDescriptor,
  type AnyDescriptor,
  type Shape,
} from './descriptors.js';

/** A node of the serialized JSON-Schema-ish dialect. */
export type SchemaNode = {
  type?: string | string[];
  format?: 'timestamp';
  enum?: string[];
  items?: SchemaNode;
  passthrough?: true;
  required?: string[];
  properties?: Record<string, SchemaNode>;
};

export interface SchemaNodeError {
  path: string;
  message: string;
}

export type ParseSchemaNodeResult =
  | { ok: true; node: SchemaNode }
  | { ok: false; errors: SchemaNodeError[] };

export interface ParseSchemaNodeOptions {
  /** Require a top-level shape body or descriptor. Defaults to either. */
  expected?: 'shape' | 'descriptor' | 'either';
  /** Restrict descriptors to string, number, array, and object nodes. */
  simple?: boolean;
}

/**
 * Safely parse an untrusted lock-dialect node.
 *
 * Unlike `deserialize`, this validates every field and combination before
 * returning a canonical clone suitable for later deserialization.
 */
export function parseSchemaNode(
  value: unknown,
  options: ParseSchemaNodeOptions = {},
): ParseSchemaNodeResult {
  const errors: SchemaNodeError[] = [];
  const expected = options.expected ?? 'either';
  const node = parseNode(value, '', expected, options.simple === true, errors);
  return errors.length === 0 && node !== undefined
    ? { ok: true, node }
    : { ok: false, errors };
}

function parseNode(
  value: unknown,
  path: string,
  expected: 'shape' | 'descriptor' | 'either',
  simple: boolean,
  errors: SchemaNodeError[],
): SchemaNode | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    errors.push({ path, message: `expected an object, got ${schemaTypeName(value)}` });
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  const hasType = Object.prototype.hasOwnProperty.call(raw, 'type');
  const actual = hasType ? 'descriptor' : 'shape';
  if (expected !== 'either' && actual !== expected) {
    errors.push({ path, message: `expected a ${expected} schema node` });
    return undefined;
  }
  return actual === 'shape'
    ? parseShapeNode(raw, path, simple, errors)
    : parseDescriptorNode(raw, path, simple, errors);
}

function parseShapeNode(
  raw: Record<string, unknown>,
  path: string,
  simple: boolean,
  errors: SchemaNodeError[],
): SchemaNode {
  rejectSchemaKeys(raw, ['required', 'properties'], path, errors);
  const out: SchemaNode = {};
  const properties = raw['properties'];
  if (
    typeof properties !== 'object' ||
    properties === null ||
    Array.isArray(properties)
  ) {
    errors.push({
      path: schemaChild(path, 'properties'),
      message: 'required properties object is missing or invalid',
    });
  } else {
    const parsed: Record<string, SchemaNode> = Object.create(null);
    for (const [key, child] of Object.entries(properties)) {
      const node = parseNode(
        child,
        schemaChild(schemaChild(path, 'properties'), key),
        'descriptor',
        simple,
        errors,
      );
      if (node !== undefined) parsed[key] = node;
    }
    out.properties = parsed;
  }
  const required = raw['required'];
  if (required !== undefined) {
    if (
      !Array.isArray(required) ||
      !required.every((key) => typeof key === 'string') ||
      new Set(required).size !== required.length
    ) {
      errors.push({
        path: schemaChild(path, 'required'),
        message: 'must be an array of unique property-name strings',
      });
    } else {
      out.required = [...required];
      if (properties !== null && typeof properties === 'object' && !Array.isArray(properties)) {
        for (const key of required) {
          if (!Object.prototype.hasOwnProperty.call(properties, key)) {
            errors.push({
              path: schemaChild(path, 'required'),
              message: `names undeclared property ${JSON.stringify(key)}`,
            });
          }
        }
      }
    }
  }
  return out;
}

function parseDescriptorNode(
  raw: Record<string, unknown>,
  path: string,
  simple: boolean,
  errors: SchemaNodeError[],
): SchemaNode | undefined {
  const type = raw['type'];
  if (Array.isArray(type)) {
    rejectSchemaKeys(raw, ['type'], path, errors);
    if (
      simple ||
      type.length === 0 ||
      !type.every((token) =>
        token === 'string' || token === 'number' || token === 'object'
      ) ||
      new Set(type).size !== type.length
    ) {
      errors.push({
        path: schemaChild(path, 'type'),
        message: simple
          ? 'union schemas are not allowed in the simple subset'
          : 'must contain unique string, number, or object type tokens',
      });
      return undefined;
    }
    return { type: [...type] };
  }
  if (
    type !== 'string' &&
    type !== 'number' &&
    type !== 'array' &&
    type !== 'object'
  ) {
    errors.push({
      path: schemaChild(path, 'type'),
      message: `unknown type token ${JSON.stringify(type)}`,
    });
    return undefined;
  }
  if (type === 'string') {
    rejectSchemaKeys(raw, ['type', 'format', 'enum'], path, errors);
    if (raw['format'] !== undefined && raw['format'] !== 'timestamp') {
      errors.push({ path: schemaChild(path, 'format'), message: 'must be "timestamp"' });
    }
    if (
      raw['enum'] !== undefined &&
      (!Array.isArray(raw['enum']) ||
        !raw['enum'].every((item) => typeof item === 'string'))
    ) {
      errors.push({ path: schemaChild(path, 'enum'), message: 'must be an array of strings' });
    }
    if (simple && (raw['format'] !== undefined || raw['enum'] !== undefined)) {
      errors.push({
        path,
        message: 'timestamp and enum schemas are not allowed in the simple subset',
      });
    }
    const out: SchemaNode = { type: 'string' };
    if (raw['format'] === 'timestamp') out.format = 'timestamp';
    if (Array.isArray(raw['enum'])) out.enum = [...raw['enum']] as string[];
    return out;
  }
  if (type === 'number') {
    rejectSchemaKeys(raw, ['type'], path, errors);
    return { type: 'number' };
  }
  if (type === 'array') {
    rejectSchemaKeys(raw, ['type', 'items'], path, errors);
    const items = parseNode(
      raw['items'],
      schemaChild(path, 'items'),
      'descriptor',
      simple,
      errors,
    );
    return items === undefined ? undefined : { type: 'array', items };
  }
  rejectSchemaKeys(raw, ['type', 'passthrough', 'required', 'properties'], path, errors);
  if (raw['passthrough'] === true) return { type: 'object', passthrough: true };
  if (raw['passthrough'] !== undefined) {
    errors.push({ path: schemaChild(path, 'passthrough'), message: 'must be true when present' });
  }
  const shapeRaw: Record<string, unknown> = {};
  if (raw['required'] !== undefined) shapeRaw['required'] = raw['required'];
  if (raw['properties'] !== undefined) shapeRaw['properties'] = raw['properties'];
  const shape = parseShapeNode(shapeRaw, path, simple, errors);
  return { type: 'object', ...shape };
}

function rejectSchemaKeys(
  raw: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  errors: SchemaNodeError[],
): void {
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) {
      errors.push({ path: schemaChild(path, key), message: 'unexpected property' });
    }
  }
}

function schemaChild(path: string, key: string): string {
  return path === '' ? key : `${path}.${key}`;
}

function schemaTypeName(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

// ---------------------------------------------------------------------------
// serialize
// ---------------------------------------------------------------------------

/** Serialize a descriptor or a shape to the lock JSON dialect. */
export function serialize(input: AnyDescriptor | Shape): SchemaNode {
  return isDescriptor(input)
    ? serializeDescriptor(input)
    : serializeShape(input);
}

function serializeDescriptor(d: AnyDescriptor): SchemaNode {
  switch (d.kind) {
    case 'string':
      return { type: 'string' };
    case 'number':
      return { type: 'number' };
    case 'timestamp':
      return { type: 'string', format: 'timestamp' };
    case 'enum':
      return { type: 'string', enum: [...d.values] };
    case 'array':
      return { type: 'array', items: serializeDescriptor(d.item) };
    case 'union': {
      const tokens: string[] = [];
      for (const member of d.members) {
        const memberType = serializeDescriptor(member).type;
        const asArray = Array.isArray(memberType)
          ? memberType
          : memberType === undefined
            ? []
            : [memberType];
        for (const tok of asArray) {
          // Only scalar tokens and the bare object token are representable as
          // a union member in the lock dialect (a `type` string[] has nowhere
          // to record an array's `items` or a shaped object's `properties`).
          // Emitting an 'array' token here would produce a lock that
          // deserialize cannot read — reject it at the source instead.
          if (tok !== 'string' && tok !== 'number' && tok !== 'object') {
            throw new Error(
              `cannot serialize union member with type token ${JSON.stringify(tok)}: ` +
                `only 'string', 'number', and 'object' are representable as union members`,
            );
          }
          if (!tokens.includes(tok)) tokens.push(tok);
        }
      }
      return { type: tokens };
    }
    case 'object':
      return d.shape === undefined
        ? { type: 'object', passthrough: true }
        : { type: 'object', ...serializeShape(d.shape) };
  }
}

/** Serialize a shape to `{ required?, properties }`; `required` omitted when empty. */
export function serializeShape(shape: Shape): SchemaNode {
  const required: string[] = [];
  // Null-prototype accumulator: a `__proto__` field assigns as an own property
  // rather than tripping the inherited setter (which would drop the field and
  // corrupt the accumulator's prototype).
  const properties: Record<string, SchemaNode> = Object.create(null);
  for (const [key, desc] of Object.entries(shape)) {
    if (desc.optional !== true) required.push(key);
    properties[key] = serializeDescriptor(desc);
  }
  const out: SchemaNode = {};
  if (required.length > 0) out.required = required;
  out.properties = properties;
  return out;
}

// ---------------------------------------------------------------------------
// deserialize
// ---------------------------------------------------------------------------

/** Deserialize a lock-dialect node back to internal descriptor / shape form. */
export function deserialize(node: SchemaNode): AnyDescriptor | Shape {
  if (typeof node !== 'object' || node === null || Array.isArray(node)) {
    throw new Error(
      `invalid lock node: expected an object, got ${
        node === null ? 'null' : Array.isArray(node) ? 'array' : typeof node
      }`,
    );
  }
  if (node.type !== undefined) return deserializeDescriptor(node);
  if (node.properties !== undefined) return deserializeShape(node);
  // Neither a typed node nor a shape body: default to a passthrough object.
  return { kind: 'object' };
}

function tokenToDescriptor(token: string): AnyDescriptor {
  switch (token) {
    case 'number':
      return { kind: 'number' };
    case 'object':
      return { kind: 'object' };
    case 'string':
      return { kind: 'string' };
    default:
      throw new Error(`invalid lock node: unknown type token ${JSON.stringify(token)}`);
  }
}

function deserializeDescriptor(node: SchemaNode): AnyDescriptor {
  const type = node.type;

  if (Array.isArray(type)) {
    return {
      kind: 'union',
      members: type.map(tokenToDescriptor),
    } satisfies AnyDescriptor;
  }

  switch (type) {
    case 'number':
      return { kind: 'number' };
    case 'array':
      return {
        kind: 'array',
        item: node.items ? deserializeDescriptor(node.items) : { kind: 'object' },
      };
    case 'object':
      return node.passthrough === true
        ? { kind: 'object' }
        : { kind: 'object', shape: deserializeShape(node) };
    case 'string':
      if (node.enum !== undefined) {
        if (!Array.isArray(node.enum)) {
          throw new Error(
            `invalid lock node: enum must be an array, got ${typeof node.enum}`,
          );
        }
        return { kind: 'enum', values: [...node.enum] };
      }
      if (node.format === 'timestamp') return { kind: 'timestamp' };
      return { kind: 'string' };
    default:
      throw new Error(
        `invalid lock node: unknown type token ${JSON.stringify(type)}`,
      );
  }
}

/** Deserialize a `{ required?, properties }` node to a shape (mutable record). */
export function deserializeShape(node: SchemaNode): Shape {
  const required = new Set(node.required ?? []);
  const properties = node.properties ?? {};
  // Null-prototype accumulator: a `__proto__` key coming from untrusted lock
  // JSON assigns as an own property instead of invoking the inherited setter
  // (which would silently drop the field and replace this object's prototype).
  const shape: Record<string, AnyDescriptor> = Object.create(null);
  for (const [key, child] of Object.entries(properties)) {
    const desc = deserializeDescriptor(child);
    shape[key] = required.has(key) ? desc : { ...desc, optional: true };
  }
  return shape;
}
