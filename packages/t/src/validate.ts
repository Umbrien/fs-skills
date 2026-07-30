/**
 * Validation: check real data against a spec (descriptor or shape).
 *
 * Lenient / validate-on-read semantics: unknown extra keys on an object are
 * allowed (objects behave passthrough-ish for reading real files); only
 * declared fields and required presence are enforced.
 */

import {
  isDescriptor,
  type AnyDescriptor,
  type Shape,
} from './descriptors.js';

export interface ValidationError {
  /** Dotted / indexed path into the value ('' = root). */
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

/** Validate `value` against `spec` (a descriptor or a shape). */
export function validate(
  spec: AnyDescriptor | Shape,
  value: unknown,
): ValidationResult {
  const errors: ValidationError[] = [];
  if (isDescriptor(spec)) {
    validateDescriptor(spec, value, '', errors);
  } else {
    validateShape(spec, value, '', errors);
  }
  return { valid: errors.length === 0, errors };
}

/**
 * A date-shaped string: leading `YYYY-MM-DD`, with an optional ISO time part
 * (`THH:MM(:SS)?(.fff)?` and an optional `Z`/`±HH:MM` offset). Accepts both the
 * full UTC ISO timestamp the docs specify and a bare date, while rejecting
 * numeric fragments that `Date.parse` would otherwise coerce.
 */
const TIMESTAMP_RE =
  /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validateDescriptor(
  d: AnyDescriptor,
  value: unknown,
  path: string,
  errors: ValidationError[],
): void {
  switch (d.kind) {
    case 'string':
      if (typeof value !== 'string') {
        errors.push({ path, message: `expected string, got ${typeName(value)}` });
      }
      return;

    case 'number':
      if (typeof value !== 'number' || Number.isNaN(value)) {
        errors.push({ path, message: `expected number, got ${typeName(value)}` });
      }
      return;

    case 'timestamp':
      if (typeof value !== 'string') {
        errors.push({ path, message: `expected timestamp string, got ${typeName(value)}` });
      } else if (!TIMESTAMP_RE.test(value) || Number.isNaN(Date.parse(value))) {
        // Require a date-shaped string (leading YYYY-MM-DD, optional ISO time)
        // in addition to being Date.parse-able. Bare fragments like "42" parse
        // under Date.parse but don't denote a real timestamp.
        errors.push({ path, message: `invalid timestamp: ${JSON.stringify(value)}` });
      }
      return;

    case 'enum':
      if (typeof value !== 'string' || !d.values.includes(value)) {
        errors.push({
          path,
          message: `expected one of ${d.values.map((v) => JSON.stringify(v)).join(', ')}`,
        });
      }
      return;

    case 'array':
      if (!Array.isArray(value)) {
        errors.push({ path, message: `expected array, got ${typeName(value)}` });
        return;
      }
      value.forEach((item, i) => {
        validateDescriptor(d.item, item, `${path}[${i}]`, errors);
      });
      return;

    case 'union': {
      for (const member of d.members) {
        const local: ValidationError[] = [];
        validateDescriptor(member, value, path, local);
        if (local.length === 0) return; // matched a member
      }
      errors.push({ path, message: 'did not match any union member' });
      return;
    }

    case 'object':
      if (!isPlainObject(value)) {
        errors.push({ path, message: `expected object, got ${typeName(value)}` });
        return;
      }
      if (d.shape !== undefined) validateShape(d.shape, value, path, errors);
      return;
  }
}

function validateShape(
  shape: Shape,
  value: unknown,
  path: string,
  errors: ValidationError[],
): void {
  if (!isPlainObject(value)) {
    errors.push({ path, message: `expected object, got ${typeName(value)}` });
    return;
  }
  for (const [key, desc] of Object.entries(shape)) {
    const childPath = path === '' ? key : `${path}.${key}`;
    const present = Object.prototype.hasOwnProperty.call(value, key);
    if (!present) {
      if (desc.optional !== true) {
        errors.push({ path: childPath, message: 'required field is missing' });
      }
      continue;
    }
    validateDescriptor(desc, value[key], childPath, errors);
  }
}

function typeName(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}
