import { describe, expect, it } from 'vitest';
import * as v8 from 'telejson-v8';
import * as v9 from 'telejson-v9';
import { parse } from '../../dist/index.js';

describe.each([
  ['8.0.0', v8],
  ['9.0.0', v9],
])('reading an Error written by TeleJSON %s', (_, legacy) => {
  it.each([
    ['without a matching root key', {}],
    ['with a different value at the same root key', { x: { code: 1 } }],
  ])('keeps the original detail under an empty key %s', (_, root) => {
    const x = { code: 2 };
    const error = Object.assign(new Error('x'), { detail: x, '': { x } });
    const wire = legacy.stringify({ ...root, '': { x, error } });

    expect(legacy.parse(wire)[''].error.detail).toEqual(x);
    expect(parse(wire)[''].error.detail).toEqual(x);
  });
});
