import { describe, expect, it } from 'vitest';
import * as v8 from 'telejson-v8';
import * as v9 from 'telejson-v9';
import { parse, stringify } from '../../dist/index.js';

it('keeps a reference to the root when an empty key contains the same name', () => {
  const x = { code: 1 };
  const error = Object.assign(new Error('x'), { detail: x });
  const result = parse(stringify({ x, '': { x: { code: 2 }, error } }));

  expect(result[''].error.detail).toBe(result.x);
  expect(result[''].x).toEqual({ code: 2 });
});

describe.each([
  ['8.0.0', v8],
  ['9.0.0', v9],
])('empty keys with TeleJSON %s', (_, legacy) => {
  it('lets older readers follow references through an empty key', () => {
    const root = {};
    root[''] = { parent: root };
    root.alias = root[''];

    const parsed = legacy.parse(stringify(root));
    expect(parsed[''].parent).toBe(parsed);
    expect(parsed.alias).toBe(parsed['']);
  });

  it('reads an older payload with an empty key after a shared value', () => {
    const item = { id: 1 };
    const parsed = parse(legacy.stringify({ item, alias: item, '': 'last' }));

    expect(parsed.item).toEqual(item);
    expect(parsed.alias).toBe(parsed.item);
    expect(parsed['']).toBe('last');
  });
});
