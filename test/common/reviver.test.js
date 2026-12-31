import { expect, it } from 'vitest';
import { reviver, stringify } from '../../dist/index.js';

it('keeps reference resolution local to one parse when a reviver is reused', () => {
  const revive = reviver();
  const detail = { code: 1 };
  const error = Object.assign(new Error('x'), { detail });
  const first = JSON.parse(stringify({ detail, error, alias: detail }), revive);
  const second = JSON.parse('{"detail":{"code":2}}', revive);

  expect(second.detail.code).toBe(2);
  expect(first.error.detail).toBe(first.detail);
  expect(first.alias).toBe(first.detail);
});
