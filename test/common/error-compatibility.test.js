import { describe, expect, it } from 'vitest';
import * as v8 from 'telejson-v8';
import * as v9 from 'telejson-v9';
import { parse, stringify } from '../../dist/index.js';

it('keeps new Error references absolute when an empty key contains the same names', () => {
  const detail = { code: 1 };
  const error = Object.assign(new Error('x'), { detail });
  error.self = error;
  error[''] = { detail: { code: 2 }, error: { code: 3 } };

  const result = parse(stringify({ detail, error }));
  expect(result.error.detail).toBe(result.detail);
  expect(result.error.self).toBe(result.error);
  expect(result.error['']).toEqual(error['']);
});

describe.each([
  ['8.0.0', v8],
  ['9.0.0', v9],
])('errors with TeleJSON %s', (_, legacy) => {
  it('resumes at root depth after a nested reference to a root Error', () => {
    const error = new Error('x');
    error.detail = { code: 1 };
    error.ctx = { error };
    error.alias = error.detail;
    const encoded = stringify(error, { maxDepth: 2 });

    for (const result of [parse(encoded), legacy.parse(encoded)]) {
      expect(result.detail).toEqual({ code: 1 });
      expect(result.alias).toBe(result.detail);
    }
  });

  it('only adds inert text to a root Error, after the existing properties', () => {
    const shared = { x: 1 };
    const cause = { shared, marker: '_bigint_user' };
    cause.self = cause;
    const error = Object.assign(new Error('_regexp_ab|c', { cause }), { shared, list: [shared] });
    error['_constructor-name_'] = 'HttpError';
    error.stack = 'mocked stack';

    const encoded = stringify(error);
    expect(encoded.slice(0, encoded.indexOf(',"__rootError__"'))).toBe(
      '{"shared":{"x":1},"list":["_duplicate_[\\"shared\\"]"],"_constructor-name_":"HttpError"'
    );

    const { __rootError__: details, ...old } = legacy.parse(encoded);
    expect(old).toEqual({ shared, list: [shared], '_constructor-name_': 'HttpError' });
    expect(old.list[0]).toBe(old.shared);
    expect(Object.keys(details)).toEqual(['name', 'message', 'stack', 'cause']);
    expect(details.message).toBe('["_regexp_ab|c"]');
    expect(() => JSON.stringify(details)).not.toThrow();
  });

  it('keeps everything an older reader restored from a root Error', () => {
    const shared = { x: 1 };
    const error = new Error('boom', { cause: new Error('cause') });
    error.stack = 'mocked stack';
    error.config = { url: '/' };
    error.response = { config: error.config };
    error.ctx = { a: shared, b: shared, error };
    error.ctx.self = error.ctx;
    error.self = error;
    error[''] = { error, shared };

    const old = legacy.parse(stringify(error));
    expect(old.response.config).toBe(old.config);
    expect(old.config).toEqual({ url: '/' });
    expect(old.ctx.a).toEqual({ x: 1 });
    expect(old.ctx.b).toBe(old.ctx.a);
    expect(old.ctx.self).toBe(old.ctx);
    expect(old.self).toBe(old);
    expect(old.ctx.error).toBeInstanceOf(Error);
    expect(old.ctx.error.message).toBe('boom');
    expect(old[''].shared).toBe(old.ctx.a);
  });

  it('keeps a shallow value first seen inside an inline Error property', () => {
    const detail = { value: 2 };
    const shared = { detail };
    const error = Object.assign(new Error('x'), { shared });
    const encoded = stringify({ deep: { nested: { shared } }, error, detail }, { maxDepth: 3 });

    const current = parse(encoded);
    expect(current.deep.nested.shared.detail).toBe('[Object]');
    expect(current.error.shared).toBe(current.deep.nested.shared);
    expect(current.detail).toEqual(detail);

    const old = legacy.parse(encoded);
    expect(old.error.shared.detail).toEqual(detail);
    expect(old.detail).toEqual(detail);
  });

  it('keeps later aliases outside nested inline Error properties', () => {
    const detail = { value: { code: 2 } };
    const child = [{ detail }];
    const shared = Object.assign(new Error('nested'), { child, sibling: { detail } });
    const error = Object.assign(new Error('outer'), { shared, detail });
    const encoded = stringify(
      { deep: [[[{ child, shared }]]], error, detail, alias: detail },
      { maxDepth: 5 }
    );

    const current = parse(encoded);
    expect(current.error.shared).toBe(current.deep[0][0][0].shared);
    expect(current.detail).toEqual(detail);
    expect(current.error.detail).toBe(current.detail);
    expect(current.alias).toBe(current.detail);

    const old = legacy.parse(encoded);
    expect(old.error.shared.child[0].detail.value).toBe('[Object]');
    expect(old.error.shared.sibling.detail).toEqual(detail);
    expect(old.error.detail).toEqual(detail);
    expect(old.detail).toEqual(detail);
    expect(old.alias).toBe(old.detail);
  });

  it('keeps a previously sent Error readable as a cause', () => {
    const cause = new Error('original');
    const error = new Error('wrapped', { cause });
    const encoded = stringify({ args: [{ cause, error }] });

    const [old] = legacy.parse(encoded).args;
    expect(old.error.cause).toBeInstanceOf(Error);
    expect(old.error.cause.message).toBe('original');

    const [current] = parse(encoded).args;
    expect(current.error.cause).toBe(current.cause);
  });

  it('keeps shared data on an Error under an empty key', () => {
    const detail = { code: 1 };
    const error = Object.assign(new Error('x'), { detail });
    const encoded = stringify({ args: [{ previous: new Error('previous'), detail, '': error }] });

    expect(legacy.parse(encoded).args[0][''].detail).toEqual(detail);
  });

  it('keeps a custom errorReferences field separate from the wrapper', () => {
    const detail = { nested: { code: 1 } };
    const error = Object.assign(new Error('x'), { errorReferences: detail });
    const encoded = stringify({ detail, error, alias: detail });

    expect(legacy.parse(encoded).error.errorReferences).toEqual(detail);
    const current = parse(encoded);
    expect(current.error.errorReferences).toBe(current.detail);
    expect(current.alias).toBe(current.detail);
  });

  it('keeps a shared cause on both errors for older readers', () => {
    const cause = new Error('original');
    const first = new Error('first', { cause });
    const second = new Error('second', { cause });
    const encoded = stringify({ first, second });

    const old = legacy.parse(encoded);
    expect(old.first.cause.message).toBe('original');
    expect(old.second.cause.message).toBe('original');

    const current = parse(encoded);
    expect(current.second.cause).toBe(current.first.cause);
  });

  it('restores a reference inside an Error written by an older version', () => {
    const detail = { code: 1 };
    const error = Object.assign(new Error('x'), { detail });
    const parsed = parse(legacy.stringify({ detail, error }));

    expect(parsed.error).toBeInstanceOf(Error);
    expect(parsed.error.detail).toBe(parsed.detail);
    expect(parsed.detail).toEqual(detail);
  });
});
