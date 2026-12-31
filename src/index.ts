import isRegExp from 'is-regex';
import isFunction from 'is-function';
import isSymbol from 'is-symbol';
import isObjectAny from 'isobject';
import { get } from 'lodash-es';
import { extractEventHiddenProperties } from './dom-event';

const isObject = isObjectAny as <T = object>(val: any) => val is T;

const dateFormat = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

export interface Options {
  allowRegExp: boolean;
  allowSymbol: boolean;
  allowDate: boolean;
  allowUndefined: boolean;
  allowError: boolean;
  maxDepth: number;
  space: number | undefined;
}

export const isJSON = (input: string) => input.match(/^[\[\{\"\}].*[\]\}\"]$/);

function convertUnconventionalData(data: unknown) {
  if (!isObject(data)) {
    return data;
  }

  let result: any = data;
  let wasMutated = false;

  // `Event` has a weird structure, for details see `extractEventHiddenProperties` doc
  // Plus we need to check if running in a browser to ensure `Event` exist and
  // is really the dom Event class.
  if (typeof Event !== 'undefined' && data instanceof Event) {
    result = extractEventHiddenProperties(result);
    wasMutated = true;
  }

  result = Object.keys(result).reduce((acc, key) => {
    try {
      // Try accessing a property to test if we are allowed to do so
      // We have a if statement, and not a optional chaining, because webpack4 doesn't support it, and react-native uses it
      if (result[key]) {
        result[key].toJSON;
      }

      acc[key] = result[key];
    } catch (_err) {
      wasMutated = true;
    }
    return acc;
  }, {} as any);

  return wasMutated ? result : data;
}

// What a plain copy of an Error lacks. Each value is written as text, so that readers which
// don't know about it can't trip over markers, links or cycles in it.
const getErrorDetails = (error: Error, options: Options) => {
  const details: Record<string, string> = {};
  const add = (key: string, read: () => unknown) => {
    try {
      const value = read();
      if (value !== undefined && !Object.prototype.propertyIsEnumerable.call(error, key)) {
        details[key] = JSON.stringify([value], replacer(options));
      }
    } catch (_err) {
      // Leave out what can't be read or written
    }
  };

  add('name', () => error.name);
  add('message', () => error.message);
  add('stack', () => error.stack);
  add('cause', () => (error as { cause?: unknown }).cause);
  add('_constructor-name_', () => error.constructor.name);
  return details;
};

export const replacer = function replacer(options: Options = defaultOptions): any {
  let objects: Map<any, string>;
  let map: Map<any, any>;
  let stack: any[];
  let keys: string[];
  let inlineCopies: { depth: number; added: unknown[] }[];
  let convertedHolders: Map<object, object>;
  const errorReferences = new WeakMap<object, Record<string, string>>();
  const rootErrors = new WeakMap<object, Error>();

  return function replace(this: any, key: string, value: any) {
    try {
      // JSON.stringify passes the holder as `this`. Only the initial empty key
      // belongs to a fresh wrapper outside the current traversal.
      const origin = map?.get(this) ?? this;
      if (key === '' && !objects?.has(this) && !stack?.includes(origin)) {
        keys = [];
        objects = new Map([[value, '[]']]);
        map = new Map();
        stack = [];
        inlineCopies = [];
        convertedHolders = new Map();

        try {
          if (options.allowError && value instanceof Error) {
            // Older readers resolve links before converting an Error, so for them the root has
            // to stay a plain object. Keep the details last, after everything they do know.
            const holder = { ...value, __rootError__: true };
            objects.set(holder, '[]');
            rootErrors.set(holder, value);
            return holder;
          }
        } catch (_err) {
          // Write an Error that can't be converted as is
        }

        return value;
      }

      const rootError = rootErrors.get(this);
      if (key === '__rootError__' && rootError) {
        return getErrorDetails(rootError, options);
      }

      while (stack.length && origin !== stack[0]) {
        const copy = inlineCopies[inlineCopies.length - 1];
        if (copy?.depth === stack.length) {
          for (const added of copy.added) {
            objects.delete(added);
          }
          inlineCopies.pop();
        }
        stack.shift();
        keys.pop();
      }

      if (typeof value === 'boolean') {
        return value;
      }

      if (value === undefined) {
        if (!options.allowUndefined) {
          return undefined;
        }
        return '_undefined_';
      }

      if (value === null) {
        return null;
      }

      if (typeof value === 'number') {
        if (value === Number.NEGATIVE_INFINITY) {
          return '_-Infinity_';
        }
        if (value === Number.POSITIVE_INFINITY) {
          return '_Infinity_';
        }
        if (Number.isNaN(value)) {
          return '_NaN_';
        }

        return value;
      }

      if (typeof value === 'bigint') {
        return `_bigint_${value.toString()}`;
      }

      if (typeof value === 'string') {
        // Only tag a real Date whose toJSON result has the existing timestamp format.
        if (this[key] instanceof Date && dateFormat.test(value)) {
          if (!options.allowDate) {
            return undefined;
          }
          return `_date_${value}`;
        }

        return value;
      }

      if (isRegExp(value)) {
        if (!options.allowRegExp) {
          return undefined;
        }
        return `_regexp_${value.flags}|${value.source}`;
      }

      if (isFunction(value)) {
        return undefined;
      }

      if (isSymbol(value)) {
        if (!options.allowSymbol) {
          return undefined;
        }

        const globalRegistryKey = Symbol.keyFor(value);
        if (globalRegistryKey !== undefined) {
          return `_gsymbol_${globalRegistryKey}`;
        }

        return `_symbol_${value.toString().slice(7, -1)}`;
      }

      // The Error wrapper and its two property bags occupy a single level in the decoded data.
      if (origin !== this && value === origin) {
        return value;
      }

      if (origin !== this && value === errorReferences.get(origin)) {
        return Object.keys(value).length ? value : undefined;
      }

      if (stack.length >= options.maxDepth) {
        if (Array.isArray(value)) {
          return `[Array(${value.length})]`;
        }
        return '[Object]';
      }

      if (value === (rootError ?? this)) {
        return `_duplicate_${JSON.stringify(keys)}`;
      }

      const isError = value instanceof Error && options.allowError;
      const found = objects.get(value);
      if (found && !(isError && found === '[]')) {
        const duplicate = `_duplicate_${found}`;
        const references = errorReferences.get(this);
        if (!references || found === '[]') {
          return duplicate;
        }

        // Older readers copy Error properties before resolving references. Inline the value
        // where possible and keep the absolute link on the wrapper, including for cycles.
        references[key] = duplicate;
        if (stack.includes(convertedHolders.get(value) ?? value)) {
          return null;
        }
      }

      let converted: unknown;
      if (isError) {
        const errorProperties = {
          // @ts-expect-error cause is not defined in the current tsconfig target(es2020)
          ...(value.cause ? { cause: value.cause } : {}),
          ...value,
          name: value.name,
          message: value.message,
          stack: value.stack,
          '_constructor-name_': value.constructor.name,
        };
        const references: Record<string, string> = Object.create(null);
        errorReferences.set(errorProperties, references);
        converted = {
          __isConvertedError__: true,
          errorProperties,
          // Keep this last. Visiting errorProperties fills in the links.
          errorReferences: references,
        };

        map.set(converted, errorProperties);
        map.set(references, errorProperties);
      } else if (
        value?.constructor?.name &&
        value.constructor.name !== 'Object' &&
        !Array.isArray(value)
      ) {
        converted = {
          __isClassInstance__: true,
          __className__: value.constructor.name,
          ...Object.getOwnPropertyNames(value).reduce(
            (acc, prop) => {
              try {
                acc[prop] = value[prop];
              } catch (_err) {
                // Skip properties that throw on access
              }
              return acc;
            },
            {} as Record<string, any>
          ),
        };
      } else {
        converted = Array.isArray(value) ? value : convertUnconventionalData(value);
      }

      const holder = map.get(converted) ?? converted;
      keys.push(key);
      stack.unshift(holder);
      if (found && found !== '[]') {
        // New readers replace this copy with the original, which may have been truncated
        // by maxDepth. Paths first seen inside the copy are only valid until we leave it.
        inlineCopies.push({ depth: stack.length, added: [] });
      } else {
        objects.set(value, JSON.stringify(keys));
        inlineCopies[inlineCopies.length - 1]?.added.push(value);
      }
      if (value !== holder) {
        // A nested copy of a root Error must not redirect later visits to the root itself.
        convertedHolders.set(value, holder);
      }
      return converted;
    } catch (_e) {
      return undefined;
    }
  };
};

interface ValueContainer {
  '_constructor-name_'?: string;

  [keys: string]: any;
}

interface Reference {
  target: string;
  container: ValueContainer;
  path: string[];
}

export const reviver = function reviver(options: Options = defaultOptions): any {
  // JSON.parse walks up from the leaves. Keep unresolved links on their parent so that
  // reusing this callback cannot retain or rewrite an earlier parse.
  const pending = new WeakMap<object, Reference[]>();

  return function revive(this: ValueContainer, key: string, value: ValueContainer | string) {
    if (typeof value === 'object' && value !== null) {
      const refs = pending.get(value);
      let result = value;
      if (value.__isConvertedError__) {
        const { message, ...properties } = value.errorProperties;
        result = Object.assign(new Error(message), properties);
        for (const ref of refs ?? []) {
          // 8.0.0 and 9.0.0 resolved direct links against the empty-key value before
          // copying the properties onto the Error. New errorReferences are absolute.
          if (
            ref.container === value.errorProperties &&
            ref.path.length &&
            !ref.path.includes('')
          ) {
            const local = get(value.errorProperties[''], ref.path);
            if (local !== null && typeof local === 'object') {
              result[ref.target] = local;
              continue;
            }
          }
          if (ref.container === value.errorProperties || ref.container === value.errorReferences) {
            ref.container = result;
          }
        }
      } else if (isObject(value.__rootError__) && key === '' && Object.keys(this).length === 1) {
        const { __rootError__, ...properties } = value;
        result = new Error();
        // The stack of an Error that was sent without one isn't the stack of this new Error.
        for (const [name, text] of Object.entries({ stack: '[]', ...__rootError__ })) {
          let detail: unknown;
          try {
            [detail] = parse(text as string, options);
          } catch (_err) {
            // Leave out what can't be read
          }
          Object.defineProperty(result, name, {
            value: detail,
            configurable: true,
            writable: true,
            enumerable: false,
          });
        }
        Object.defineProperties(result, Object.getOwnPropertyDescriptors(properties));
        for (const ref of refs ?? []) {
          if (ref.container === value) {
            ref.container = result;
          }
        }
      }

      if (!refs) {
        return result;
      }
      pending.delete(value);

      // An empty property name can precede the real root. Keep forwarding its links.
      if (key === '') {
        for (const ref of refs) {
          ref.container[ref.target] = ref.path.length ? get(result, ref.path) : result;
        }
      }

      const siblings = pending.get(this);
      if (siblings) {
        for (const ref of refs) {
          siblings.push(ref);
        }
      } else {
        pending.set(this, refs);
      }
      return result;
    }

    if (key === '_constructor-name_') {
      return value;
    }

    if (typeof value === 'string' && value.startsWith('_regexp_') && options.allowRegExp) {
      // this split isn't working correctly
      const [, flags, source] = value.match(/_regexp_([^|]*)\|(.*)/) || [];
      return new RegExp(source, flags);
    }

    if (typeof value === 'string' && value.startsWith('_date_') && options.allowDate) {
      return new Date(value.replace('_date_', ''));
    }

    if (typeof value === 'string' && value.startsWith('_duplicate_')) {
      const replacement = value.slice('_duplicate_'.length);
      const path = isJSON(replacement) ? JSON.parse(replacement) : replacement.split('.');
      const refs = pending.get(this) ?? [];
      refs.push({ target: key, container: this, path });
      pending.set(this, refs);
      return null;
    }

    if (typeof value === 'string' && value.startsWith('_symbol_') && options.allowSymbol) {
      return Symbol(value.replace('_symbol_', ''));
    }

    if (typeof value === 'string' && value.startsWith('_gsymbol_') && options.allowSymbol) {
      return Symbol.for(value.replace('_gsymbol_', ''));
    }

    if (typeof value === 'string' && value === '_-Infinity_') {
      return Number.NEGATIVE_INFINITY;
    }

    if (typeof value === 'string' && value === '_Infinity_') {
      return Number.POSITIVE_INFINITY;
    }

    if (typeof value === 'string' && value === '_NaN_') {
      return Number.NaN;
    }

    if (typeof value === 'string' && value.startsWith('_bigint_') && typeof BigInt === 'function') {
      return BigInt(value.replace('_bigint_', ''));
    }

    return value;
  };
};

const defaultOptions: Options = {
  maxDepth: 10,
  space: undefined,
  allowRegExp: true,
  allowDate: true,
  allowError: true,
  allowUndefined: true,
  allowSymbol: true,
};

export const stringify = (data: unknown, options: Partial<Options> = {}) => {
  const mergedOptions: Options = { ...defaultOptions, ...options };
  return JSON.stringify(convertUnconventionalData(data), replacer(mergedOptions), options.space);
};

const mutator = () => {
  const mutated: Map<any, boolean> = new Map();

  return function mutateUndefined(value: any) {
    // JSON.parse will not output keys with value of undefined
    // we map over a deeply nester object, if we find any value with `_undefined_`, we mutate it to be undefined
    if (isObject<{ [keys: string]: any }>(value)) {
      // biome-ignore lint/complexity/noForEach: <explanation>
      Object.entries(value).forEach(([k, v]) => {
        if (v === '_undefined_') {
          value[k] = undefined;
        } else if (!mutated.get(v)) {
          mutated.set(v, true);
          mutateUndefined(v);
        }
      });
    }
    if (Array.isArray(value)) {
      value.forEach((v, index) => {
        if (v === '_undefined_') {
          mutated.set(v, true);

          value[index] = undefined;
        } else if (!mutated.get(v)) {
          mutated.set(v, true);
          mutateUndefined(v);
        }
      });
    }
  };
};

export const parse = (data: string, options: Partial<Options> = {}) => {
  const mergedOptions: Options = { ...defaultOptions, ...options };
  const result = JSON.parse(data, reviver(mergedOptions));

  mutator()(result);

  return result;
};
