/**
 * @fs-skills/t — the shape dialect.
 *
 * Three views of one closed vocabulary:
 *   1. descriptors — `t.string()`, `t.number()`, `t.timestamp()`, `t.enum()`,
 *      `t.array()`, `t.union()`, `t.object()`, `.optional()`.
 *   2. serialize/deserialize — descriptor|shape <-> the lock JSON dialect.
 *   3. validate — real data vs. a spec.
 *
 * Zero runtime dependencies. No filesystem, no I/O.
 */

export {
  t,
  isDescriptor,
  type Infer,
  type InferShape,
  type Shape,
  type AnyDescriptor,
  type DescriptorKind,
  type StringDescriptor,
  type NumberDescriptor,
  type TimestampDescriptor,
  type EnumDescriptor,
  type ArrayDescriptor,
  type UnionDescriptor,
  type ObjectDescriptor,
  type Optionalizable,
} from './descriptors.js';

export {
  serialize,
  serializeShape,
  deserialize,
  deserializeShape,
  parseSchemaNode,
  type SchemaNode,
  type SchemaNodeError,
  type ParseSchemaNodeResult,
  type ParseSchemaNodeOptions,
} from './serialize.js';

export {
  validate,
  type ValidationResult,
  type ValidationError,
} from './validate.js';
