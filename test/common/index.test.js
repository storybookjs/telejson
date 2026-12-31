import { describe, it, expect } from 'vitest';
import * as dist from '../../dist/index.js';

const regex1 = /foo/;
const regex2 = /foo/g;
// biome-ignore lint/complexity/useRegexLiterals: <explanation>
const regex3 = new RegExp('foo', 'i');

const fn1 = (x) => x + x;
// biome-ignore lint/suspicious/noRedeclare: <explanation>
const fn2 = function x(x) {
  return x - x;
};
function fn3() {
  return x / x;
}

class SomeError extends Error {
  aCustomProperty = true;
  stack = 'mocked stack to avoid inconsistent snapshots';

  constructor() {
    super('Custom error message', { cause: { code: '001' } });
  }

  get name() {
    return 'SomeError';
  }

  fn4(x) {
    return x * x;
  }
}

const date = new Date('2018');

const nested = {
  a: {
    b: {
      c: {
        d: {
          e: {
            f: {
              g: {
                h: {
                  i: {
                    j: {
                      k: {
                        l: 'l',
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

const undef = undefined;

const data = {
  regex1,
  regex2,
  regex3,
  fn1,
  fn2,
  fn3,
  fn4(x) {
    return x * x;
  },
  date,
  error: new SomeError(),
  nested,
  undef,
};

data.cyclic = data;

const tests = ({ stringify, parse }) => {
  it('sanity', () => {
    expect(true).toBe(true);
  });

  describe('stringify', () => {
    let stringified;

    it('should not throw', () => {
      expect(() => {
        stringified = stringify(data);
      }).not.toThrow();
    });

    it('should match snapshot', () => {
      expect(stringified).toMatchSnapshot();
    });
  });

  it('parse', () => {
    const stringified = stringify(data);
    let parsed;
    expect(() => {
      parsed = parse(stringified);
    }).not.toThrow();
    expect(parsed).toMatchSnapshot();

    // test the regex
    expect(parsed.regex1.exec).toBeDefined();
    expect('aaa-foo-foo-bbb'.replace(parsed.regex1, 'BAR')).toBe('aaa-BAR-foo-bbb');
    expect('aaa-foo-foo-bbb'.replace(parsed.regex2, 'BAR')).toBe('aaa-BAR-BAR-bbb');
    expect('aaa-Foo-foo-bbb'.replace(parsed.regex3, 'BAR')).toBe('aaa-BAR-foo-bbb');

    // test the date
    expect(parsed.date).toBeInstanceOf(Date);
    expect(parsed.date.getFullYear()).toBe(2018);

    // test cyclic
    expect(parsed.cyclic.cyclic.cyclic.cyclic).toBeDefined();
    expect(parsed.cyclic.cyclic.cyclic.cyclic).toBe(parsed);

    // test Error instance
    expect(parsed.error).toBeDefined();
    expect(parsed.error.message).toEqual('Custom error message');
    expect(parsed.error.name).toEqual('SomeError');
    expect(parsed.error.stack).toEqual(data.error.stack);
    expect(parsed.error.cause).toEqual(data.error.cause);
    expect(parsed.error.aCustomProperty).toEqual(data.error.aCustomProperty);
    expect(parsed.error instanceof Error).toBe(true);

    expect(parsed.undef).toBeUndefined();
  });

  it('maxDepth', () => {
    const stringifiedDefault = stringify(data);
    const stringifiedMax5 = stringify(data, { maxDepth: 5 });
    const parsedDefault = parse(stringifiedDefault);
    const parsedMax5 = parse(stringifiedMax5);

    expect(parsedDefault.nested.a.b.c.d.e.f.g.h.i).toBeDefined();
    expect(parsedDefault.nested.a.b.c.d.e.f.g.h.i.j).toBeDefined();
    expect(parsedDefault.nested.a.b.c.d.e.f.g.h.i.j.k).not.toBeDefined();

    expect(parsedMax5.nested.a.b.c.d).toBeDefined();
    expect(parsedMax5.nested.a.b.c.d.e).toBeDefined();
    expect(parsedMax5.nested.a.b.c.d.e.f).not.toBeDefined();
  });

  it('space', () => {
    const stringifiedSpaced = stringify(data, { space: 2 });

    expect(stringifiedSpaced).toMatchSnapshot();
  });

  it('check duplicate value', () => {
    const Fruit = {
      apple: true,
      parent: {},
    };
    Fruit.cyclic = Fruit;
    const stringified = stringify(Fruit);
    const parsed = parse(stringified);

    expect(stringified).toEqual('{"apple":true,"parent":{},"cyclic":"_duplicate_[]"}');
    expect(parsed.cyclic.cyclic.cyclic.cyclic).toBeDefined();
    expect(parsed.cyclic).toBe(parsed);
    expect(parsed.cyclic.cyclic.cyclic.cyclic).toBe(parsed);
  });

  it('round-trips a cycle through an empty property name', () => {
    const root = {};
    root[''] = { parent: root };

    const parsed = parse(stringify(root));
    expect(parsed[''].parent).toBe(parsed);
  });

  it('handles an empty property on a converted class instance', () => {
    class Item {}
    const item = new Item();
    item[''] = { parent: item };

    const parsed = parse(stringify({ item }));
    expect(parsed.item[''].parent).toBe(parsed.item);
  });

  it('keeps a shared property on an Error under an empty key', () => {
    const detail = { code: 1 };
    const error = Object.assign(new Error('x'), { detail });
    const parsed = parse(stringify({ detail, '': error }));

    expect(parsed['']).toBeInstanceOf(Error);
    expect(parsed.detail).toEqual(detail);
    expect(parsed[''].detail).toBe(parsed.detail);
  });

  it('keeps an empty-key object when replacer is called without options', () => {
    const data = { '': { x: 1 } };
    expect(JSON.stringify(data, dist.replacer())).toBe('{"":{"x":1}}');
  });

  it('keeps tracking siblings after an Error with an empty property name', () => {
    const detail = { code: 1 };
    const error = Object.assign(new Error('x'), { '': detail });
    const parsed = parse(stringify({ detail, error, alias: detail }));

    expect(parsed.error['']).toBe(parsed.detail);
    expect(parsed.alias).toBe(parsed.detail);
  });

  it('round-trips dates and regular expressions with the default replacer and reviver', () => {
    const data = { '': new Date(0), pattern: /hello/gi };
    const encoded = JSON.stringify(data, dist.replacer());
    expect(JSON.parse(encoded, dist.reviver())).toEqual(data);
  });

  it('preserves references to an empty key when reusing a replacer', () => {
    const replace = dist.replacer({ maxDepth: 10 });
    const shared = { value: 1 };
    const data = { nested: { '': shared }, ref: shared };

    for (let i = 0; i < 2; i++) {
      const parsed = parse(JSON.stringify(data, replace));
      expect(parsed.ref).toBe(parsed.nested['']);
    }
  });

  it('check regExp value', () => {
    const data = { RegExpFruit: /test/g };

    const stringified = stringify(data);
    const parsed = parse(stringified);

    expect(stringified).toEqual('{"RegExpFruit":"_regexp_g|test"}');
    expect(parsed).toMatchObject(data);
  });

  it('check date value', () => {
    const data = { DateFruit: new Date('01.01.2019') };

    const stringified = stringify(data);
    const parsed = parse(stringified);

    expect(stringified).toEqual('{"DateFruit":"_date_2019-01-01T00:00:00.000Z"}');
    expect(parsed).toMatchObject(data);
    expect(parsed.DateFruit.getFullYear()).toBe(2019);
  });

  it('check symbol value', () => {
    const data = { SymbleFruit: Symbol('apple') };

    const stringified = stringify(data);
    const parsed = parse(stringified);

    expect(stringified).toEqual('{"SymbleFruit":"_symbol_apple"}');
    expect(parsed.SymbleFruit.toString()).toEqual('Symbol(apple)');
  });

  it('check global symbol value', () => {
    const data = { GlobalSymbolFruit: Symbol.for('grapes') };

    const stringified = stringify(data);
    const parsed = parse(stringified);

    expect(stringified).toEqual('{"GlobalSymbolFruit":"_gsymbol_grapes"}');
    expect(parsed.GlobalSymbolFruit.toString()).toEqual('Symbol(grapes)');
    expect(parsed.GlobalSymbolFruit).toEqual(Symbol.for('grapes'));
  });

  it('check minus Infinity value', () => {
    const data = { InfinityFruit: Number.NEGATIVE_INFINITY };

    const stringified = stringify(data);
    const parsed = parse(stringified);

    expect(stringified).toEqual('{"InfinityFruit":"_-Infinity_"}');
    expect(parsed).toMatchObject(data);
  });

  it('check Infinity value', () => {
    const data = { InfinityFruit: Number.POSITIVE_INFINITY };

    const stringified = stringify(data);
    const parsed = parse(stringified);

    expect(stringified).toEqual('{"InfinityFruit":"_Infinity_"}');
    expect(parsed).toMatchObject(data);
  });

  it('check NaN value', () => {
    const data = { NaNFruit: Number.NaN };

    const stringified = stringify(data);
    const parsed = parse(stringified);

    expect(stringified).toEqual('{"NaNFruit":"_NaN_"}');
    expect(parsed).toMatchObject(data);
  });

  it('check BigInt value', () => {
    const data = { LotOfFruits: BigInt('123456789123456789123456789123456789') };

    const stringified = stringify(data);
    const parsed = parse(stringified);

    expect(stringified).toEqual('{"LotOfFruits":"_bigint_123456789123456789123456789123456789"}');
    expect(parsed).toMatchObject(data);
  });

  it('check undefined value', () => {
    const data = { undefinedFruit: undefined };

    const stringified = stringify(data);
    const parsed = parse(stringified);

    expect(stringified).toEqual('{"undefinedFruit":"_undefined_"}');
    expect(parsed.undefinedFruit).toEqual(undefined);
    expect(Object.keys(parsed)).toEqual(['undefinedFruit']);
  });

  it('primitives should not be deduplicated', () => {
    const data = {
      bool: true,
      a: 1,
      b: '1',
      c: {
        bool: true,
        c: 1,
        d: 3,
        e: '3',
        f: {
          bool: true,
          c: '1',
          d: 3,
          e: '3',
        },
      },
    };

    const stringified = stringify(data);
    const parsed = parse(stringified);

    expect(stringified).toEqual(
      '{"bool":true,"a":1,"b":"1","c":{"bool":true,"c":1,"d":3,"e":"3","f":{"bool":true,"c":"1","d":3,"e":"3"}}}'
    );
    expect(parsed).toMatchObject(data);
  });

  it('bug', () => {
    const data = {
      a: 1,
      b: '2',
      c: Number.NaN,
      d: true,
      f: [1, 2, 3, 4, 5],
      g: undefined,
      h: null,
    };

    data.e = {
      1: data,
    };

    const stringified = stringify(data);
    expect(stringified).toMatchInlineSnapshot(
      `"{"a":1,"b":"2","c":"_NaN_","d":true,"f":[1,2,3,4,5],"g":"_undefined_","h":null,"e":{"1":"_duplicate_[]"}}"`
    );

    const parsed = parse(stringified);

    // biome-ignore lint/complexity/noForEach: <explanation>
    Object.entries(parsed).forEach((k) => {
      expect(data[k]).toEqual(parsed[k]);
    });
  });

  it('nested arrays', () => {
    const stringified = stringify({
      key: 'storybook-channel',
      event: {
        type: 'resetStoryArgs',
        args: [
          {
            storyId: 'addons-controls--basic',
            argNames: undefined,
            options: { target: 'storybook-preview-iframe' },
          },
        ],
        from: 'ca341e9487ddc',
      },
      refId: undefined,
    });
    expect(parse(stringified)).toMatchSnapshot();
  });

  it('dots in keys', () => {
    const data = { 'foo.a': 'bar', foo: { a: 'foo' }, 'foo.b': 'foo' };

    const stringified = stringify(data);

    const parsed = parse(stringified);

    expect(parsed['foo.b']).toEqual('foo');
  });

  it('filter out properties that throw on access', () => {
    const thrower = {
      a: 'foo',
      get b() {
        throw new Error('b is not allowed!');
      },
    };
    const stringified = stringify(thrower);
    const parsed = parse(stringified);

    expect(parsed).toEqual({ a: 'foo' });
  });

  it('filter out properties that throw on stringification', () => {
    const thrower = {
      a: 'foo',
      b: {
        get toJSON() {
          throw new Error('b.toJSON is not allowed!');
        },
      },
    };
    const stringified = stringify(thrower);
    const parsed = parse(stringified);

    expect(parsed).toEqual({ a: 'foo' });
  });

  it('filter for forbidden objects', () => {
    const thrower = {
      a: 'foo',
      b: new Proxy(
        {},
        {
          get() {
            throw new Error('properties on b are not allowed!');
          },
        }
      ),
    };
    const stringified = stringify(thrower);
    const parsed = parse(stringified);

    expect(parsed).toEqual({ a: 'foo' });
  });

  it('should handle class instances', () => {
    class TestClass {
      constructor() {
        this.prop1 = 'value1';
        this.prop2 = 42;
      }
      method() {
        return 'test';
      }
    }

    const instance = new TestClass();
    const stringified = stringify(instance);
    const parsed = parse(stringified);

    expect(parsed).toMatchObject({
      prop1: 'value1',
      prop2: 42,
    });
  });

  it('should handle class instances with circular references', () => {
    class Thing {
      constructor() {
        this.token = this;
      }
    }

    const instance = new Thing();
    const stringified = stringify({ instance });
    const parsed = parse(stringified);

    expect(parsed).toMatchObject(parsed);

    expect(stringified).toMatchInlineSnapshot(`"{"instance":{"__isClassInstance__":true,"__className__":"Thing","token":"_duplicate_[\\"instance\\"]"}}"`);
  });

  it('a string in ISO date format stays a string', () => {
    const data = { isoString: '2019-01-01T00:00:00.000Z', date: new Date('2019-01-01T00:00:00.000Z') };

    const parsed = parse(stringify(data));

    expect(parsed.isoString).toBe('2019-01-01T00:00:00.000Z');
    expect(parsed.date).toBeInstanceOf(Date);
  });

  it.each(['2019-01-01', 'not-a-date'])(
    'keeps %s returned by a custom Date toJSON as a string',
    (serialized) => {
      const date = new Date('2019-01-01T12:00:00.000Z');
      date.toJSON = () => serialized;

      expect(parse(stringify({ date }))).toEqual({ date: serialized });
      expect(parse(stringify({ date }, { allowDate: false }))).toEqual({ date: serialized });
    }
  );

  it('allowDate: false drops Dates but keeps ISO strings', () => {
    const data = { isoString: '2019-01-01T00:00:00.000Z', date: new Date('2019-01-01T00:00:00.000Z') };

    const stringified = stringify(data, { allowDate: false });

    expect(stringified).toEqual('{"isoString":"2019-01-01T00:00:00.000Z"}');
  });

  it('preserves shared references after an Error', () => {
    const shared = { x: 1 };
    const err = new Error('boom');
    err.stack = 'mocked stack';

    const parsed = parse(stringify({ args: { err, a: { shared }, b: { shared } } }));

    expect(parsed.args.b.shared).toEqual({ x: 1 });
    expect(parsed.args.b.shared).toBe(parsed.args.a.shared);
  });

  it('handles cyclic Error references and repeated Error instances', () => {
    const err = new Error('cyclic');
    err.stack = 'mocked stack';
    err.self = err;

    const parsed = parse(stringify({ args: { first: err, second: err } }));

    expect(parsed.args.first).toBeInstanceOf(Error);
    expect(parsed.args.first.self).toBe(parsed.args.first);
    expect(parsed.args.second).toBe(parsed.args.first);
  });

  it('preserves shared references inside an Error', () => {
    const shared = { x: 1 };
    const errFirst = Object.assign(new Error('first'), { stack: 'mocked stack', shared });
    const parsedErrFirst = parse(stringify({ a: { err: errFirst }, b: { shared } }));

    expect(parsedErrFirst.b.shared).toEqual({ x: 1 });
    expect(parsedErrFirst.b.shared).toBe(parsedErrFirst.a.err.shared);

    const errLast = Object.assign(new Error('last'), { stack: 'mocked stack', shared });
    const parsedErrLast = parse(stringify({ b: { shared }, err: errLast }));

    expect(parsedErrLast.err.shared).toEqual({ x: 1 });
    expect(parsedErrLast.err.shared).toBe(parsedErrLast.b.shared);
  });

  it('enforces maxDepth after and inside a nested Error', () => {
    const err = Object.assign(new Error('boom'), { stack: 'S', p: { q: { r: 1 } } });
    const parsed = parse(stringify({ w: { err, a: { b: { c: { d: 1 } } } } }, { maxDepth: 3 }));

    expect(parsed.w.a.b.c).toBe('[Object]');
    expect(parsed.w.err.p.q).toBe('[Object]');
  });

  it('handles a root Error referencing itself', () => {
    const err = new Error('boom');
    err.stack = 'mocked stack';
    err.ctx = { error: err };

    const parsed = parse(stringify(err));

    expect(parsed).toBeInstanceOf(Error);
    expect(parsed.message).toBe('boom');
    expect(parsed.ctx.error).toBe(parsed);
  });

  it('serializes and parses a top-level Error', () => {
    const err = new Error('Oops');
    err.stack = 'mocked stack';

    const parsed = parse(stringify(err));

    expect(parsed).toBeInstanceOf(Error);
    expect(parsed.name).toBe('Error');
    expect(parsed.message).toBe('Oops');
    expect(parsed.stack).toBe('mocked stack');

    const custom = new SomeError();
    const parsedCustom = parse(stringify(custom));

    expect(parsedCustom).toBeInstanceOf(Error);
    expect(parsedCustom.name).toBe('SomeError');
    expect(parsedCustom.message).toBe('Custom error message');
    expect(parsedCustom.stack).toBe(custom.stack);
    expect(parsedCustom.cause).toEqual(custom.cause);
    expect(parsedCustom.aCustomProperty).toBe(true);

    expect(stringify(err, { allowError: false })).toBe('{}');
  });

  it('preserves references on a root Error with an empty property key', () => {
    const err = new Error('boom');
    err.stack = 'mocked stack';
    const detail = { code: 1 };
    const shared = { x: 2 };
    err[''] = { a: 1 };
    err.detail = detail;
    err.alias = detail;
    err.self = err;
    err.ctx = { a: shared, b: shared };

    const parsed = parse(stringify(err));

    expect(parsed).toBeInstanceOf(Error);
    expect(parsed['']).toEqual({ a: 1 });
    expect(parsed.detail).toEqual({ code: 1 });
    expect(parsed.alias).toBe(parsed.detail);
    expect(parsed.self).toBe(parsed);
    expect(parsed.ctx.a).toEqual({ x: 2 });
    expect(parsed.ctx.b).toBe(parsed.ctx.a);
    expect(parsed.errorReferences).toBeUndefined();
  });

  it('parses a literal v9.0.0 payload with Error and _duplicate_', () => {
    const legacyPayload =
      '{"args":{"err":{"__isConvertedError__":true,"errorProperties":{"name":"Error","message":"boom","stack":"S","_constructor-name_":"Error"}},"a":{"s":{"x":1}},"b":{"s":"_duplicate_[\\"args\\",\\"a\\",\\"s\\"]"}}}';

    const parsed = parse(legacyPayload);

    expect(parsed.args.err).toBeInstanceOf(Error);
    expect(parsed.args.err.message).toBe('boom');
    expect(parsed.args.b.s).toEqual({ x: 1 });
    expect(parsed.args.b.s).toBe(parsed.args.a.s);
  });

};

describe('Dist', () => {
  tests(dist);
});
