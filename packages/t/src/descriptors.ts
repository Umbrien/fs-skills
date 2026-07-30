/**
 * The `t` shape dialect — descriptors.
 *
 * Every descriptor is a plain, JSON-serializable data object tagged by `kind`.
 * The factories additionally attach a chainable `.optional()` method; that
 * method is non-enumerable-friendly (it survives `JSON.stringify` as a no-op
 * because functions are dropped) and every consumer here reads only the data
 * fields (`kind`, `values`, `item`, `members`, `shape`, `optional`).
 *
 * TS types carry the ergonomics: `Infer<D>` derives the runtime TS type a
 * descriptor (or shape) describes, structurally — no phantom fields required.
 */

// ---------------------------------------------------------------------------
// Data shapes (the serializable core of every descriptor)
// ---------------------------------------------------------------------------

export type DescriptorKind =
  | 'string'
  | 'number'
  | 'timestamp'
  | 'enum'
  | 'array'
  | 'union'
  | 'object';

export interface StringDescriptor {
  readonly kind: 'string';
  readonly optional?: boolean;
}

export interface NumberDescriptor {
  readonly kind: 'number';
  readonly optional?: boolean;
}

export interface TimestampDescriptor {
  readonly kind: 'timestamp';
  readonly optional?: boolean;
}

export interface EnumDescriptor<V extends string = string> {
  readonly kind: 'enum';
  readonly values: readonly V[];
  readonly optional?: boolean;
}

export interface ArrayDescriptor<D extends AnyDescriptor = AnyDescriptor> {
  readonly kind: 'array';
  readonly item: D;
  readonly optional?: boolean;
}

export interface UnionDescriptor<
  M extends readonly AnyDescriptor[] = readonly AnyDescriptor[],
> {
  readonly kind: 'union';
  readonly members: M;
  readonly optional?: boolean;
}

export interface ObjectDescriptor<S extends Shape | undefined = Shape | undefined> {
  readonly kind: 'object';
  /** Absent shape = passthrough object (arbitrary keys). */
  readonly shape?: S;
  readonly optional?: boolean;
}

/** Any descriptor as plain data. */
export type AnyDescriptor =
  | StringDescriptor
  | NumberDescriptor
  | TimestampDescriptor
  | EnumDescriptor<string>
  | ArrayDescriptor<any>
  | UnionDescriptor<any>
  | ObjectDescriptor<any>;

/** A shape: a record mapping field names to descriptors. */
export type Shape = { readonly [key: string]: AnyDescriptor };

// ---------------------------------------------------------------------------
// Type-level inference
// ---------------------------------------------------------------------------

type Prettify<T> = { [K in keyof T]: T[K] } & {};

type RequiredKeys<S extends Shape> = {
  [K in keyof S]: S[K] extends { optional: true } ? never : K;
}[keyof S];

type OptionalKeys<S extends Shape> = {
  [K in keyof S]: S[K] extends { optional: true } ? K : never;
}[keyof S];

export type InferShape<S extends Shape> = Prettify<
  { [K in RequiredKeys<S>]: Infer<S[K]> } & {
    [K in OptionalKeys<S>]?: Infer<S[K]>;
  }
>;

/** Derive the runtime TS type a descriptor (or shape) describes. */
export type Infer<D> = D extends { kind: 'string' }
  ? string
  : D extends { kind: 'timestamp' }
    ? string
    : D extends { kind: 'number' }
      ? number
      : D extends { kind: 'enum'; values: readonly (infer V)[] }
        ? V
        : D extends { kind: 'array'; item: infer I }
          ? Infer<I>[]
          : D extends { kind: 'union'; members: readonly (infer M)[] }
            ? Infer<M>
            : D extends { kind: 'object'; shape: infer S }
              ? S extends Shape
                ? InferShape<S>
                : Record<string, unknown>
              : D extends { kind: 'object' }
                ? Record<string, unknown>
                : D extends Shape
                  ? InferShape<D>
                  : unknown;

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

/** A descriptor as returned by a factory: data plus a chainable `.optional()`. */
export type Optionalizable<D extends AnyDescriptor> = D & {
  optional(): D & { readonly optional: true };
};

function attach<D extends AnyDescriptor>(data: D): Optionalizable<D> {
  return {
    ...data,
    optional() {
      return { ...data, optional: true };
    },
  };
}

function string(): Optionalizable<StringDescriptor> {
  return attach<StringDescriptor>({ kind: 'string' });
}

function number(): Optionalizable<NumberDescriptor> {
  return attach<NumberDescriptor>({ kind: 'number' });
}

function timestamp(): Optionalizable<TimestampDescriptor> {
  return attach<TimestampDescriptor>({ kind: 'timestamp' });
}

function enumOf<const V extends string>(
  ...values: V[]
): Optionalizable<EnumDescriptor<V>> {
  return attach<EnumDescriptor<V>>({ kind: 'enum', values });
}

function array<D extends AnyDescriptor>(
  item: D,
): Optionalizable<ArrayDescriptor<D>> {
  return attach<ArrayDescriptor<D>>({ kind: 'array', item });
}

function union<M extends AnyDescriptor[]>(
  ...members: M
): Optionalizable<UnionDescriptor<M>> {
  return attach<UnionDescriptor<M>>({ kind: 'union', members });
}

function object(): Optionalizable<ObjectDescriptor<undefined>>;
function object<S extends Shape>(shape: S): Optionalizable<ObjectDescriptor<S>>;
function object(shape?: Shape): Optionalizable<ObjectDescriptor<Shape | undefined>> {
  return shape === undefined
    ? attach<ObjectDescriptor<undefined>>({ kind: 'object' })
    : attach<ObjectDescriptor<Shape>>({ kind: 'object', shape });
}

/** The `t` dialect namespace. */
export const t = {
  string,
  number,
  timestamp,
  enum: enumOf,
  array,
  union,
  object,
} as const;

// ---------------------------------------------------------------------------
// Runtime helpers
// ---------------------------------------------------------------------------

/** True when `x` is a descriptor (has a string `kind`), false for a shape. */
export function isDescriptor(x: AnyDescriptor | Shape): x is AnyDescriptor {
  return typeof (x as { kind?: unknown }).kind === 'string';
}
