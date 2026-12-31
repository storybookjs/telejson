import { describe, expect, it } from 'vitest';
import { parse, stringify } from '../../dist/index.js';

function createCrossOriginLikeObject() {
  return Object.defineProperty({}, 'toJSON', {
    get() {
      throw new DOMException(
        'Blocked a frame with origin "http://localhost:6006" from accessing a cross-origin frame.',
        'SecurityError'
      );
    },
  });
}

describe('cross-origin objects (throwing toJSON getter)', () => {
  it('skips cross-origin properties on class instances', () => {
    class Wrapper {
      ok = 'value';
      frame = createCrossOriginLikeObject();
    }

    const serialized = stringify({ wrapper: new Wrapper() });
    const parsed = parse(serialized);

    expect(parsed.wrapper).toMatchObject({
      __isClassInstance__: true,
      __className__: 'Wrapper',
      ok: 'value',
    });
    expect(parsed.wrapper).not.toHaveProperty('frame');
  });

  it('handles cross-origin elements in nested arrays', () => {
    const serialized = stringify({ items: ['a', createCrossOriginLikeObject(), 'b'] });
    const parsed = parse(serialized);

    expect(parsed.items).toEqual(['a', undefined, 'b']);
  });

  it('handles cross-origin elements in top-level arrays', () => {
    const serialized = stringify(['a', createCrossOriginLikeObject(), 'b']);
    const parsed = parse(serialized);

    expect(parsed).toEqual(['a', undefined, 'b']);
  });

  it('skips cross-origin properties on Error instances', () => {
    const err = new Error('boom');
    err.frame = createCrossOriginLikeObject();
    err.safe = 'kept';

    const serialized = stringify({ err });
    const parsed = parse(serialized);

    expect(parsed.err).toBeInstanceOf(Error);
    expect(parsed.err.message).toBe('boom');
    expect(parsed.err.safe).toBe('kept');
    expect(parsed.err).not.toHaveProperty('frame');
  });

  it('handles a top-level cross-origin object without throwing', () => {
    expect(() => stringify(createCrossOriginLikeObject())).not.toThrow();
    expect(stringify(createCrossOriginLikeObject())).toBeUndefined();
  });

  it('preserves normal arrays, class instances, and null/undefined values', () => {
    class Normal {
      a = 1;
      b = null;
      c = undefined;
    }

    const serialized = stringify({ arr: [1, null, undefined, 'x'], inst: new Normal() });
    const parsed = parse(serialized);

    expect(parsed.arr).toEqual([1, null, undefined, 'x']);
    expect(parsed.inst).toMatchObject({
      __isClassInstance__: true,
      __className__: 'Normal',
      a: 1,
      b: null,
      c: undefined,
    });
  });

  it('handles Array subclasses with custom constructors without invoking Symbol.species', () => {
    class List extends Array {
      constructor(items) {
        super(...items);
      }
    }

    expect(parse(stringify(new List(['a', 'b'])))).toEqual(['a', 'b']);
    expect(parse(stringify({ list: new List(['a', 'b']) }))).toEqual({ list: ['a', 'b'] });
    expect(parse(stringify(new List(['a', createCrossOriginLikeObject(), 'b'])))).toEqual([
      'a',
      undefined,
      'b',
    ]);
  });
});
