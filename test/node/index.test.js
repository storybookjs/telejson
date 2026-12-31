import { describe, expect, test } from 'vitest';

import * as dist from '../../dist/index';

const tests = ({ stringify, parse }) => {
  test('stringify the global object', () => {
    expect(() => stringify(global, { maxDepth: 10000 })).not.toThrow();
  });

  test('nested native Event and CustomEvent in object and array', () => {
    const event = new Event('click', { bubbles: true, cancelable: true, composed: true });
    const customEvent = new CustomEvent('custom:click', {
      bubbles: true,
      cancelable: true,
      composed: true,
      detail: { aKey: 'a Value' },
    });

    const parsedObject = parse(stringify({ key: 'value', event, customEvent }));
    expect(parsedObject).toMatchObject({
      key: 'value',
      event: {
        type: 'click',
        bubbles: true,
        cancelable: true,
        composed: true,
        timeStamp: expect.any(Number),
      },
      customEvent: {
        type: 'custom:click',
        bubbles: true,
        cancelable: true,
        composed: true,
        timeStamp: expect.any(Number),
        detail: { aKey: 'a Value' },
      },
    });

    const parsedArray = parse(stringify([event, customEvent]));
    expect(parsedArray).toMatchObject([
      {
        type: 'click',
        bubbles: true,
        cancelable: true,
        composed: true,
        timeStamp: expect.any(Number),
      },
      {
        type: 'custom:click',
        bubbles: true,
        cancelable: true,
        composed: true,
        timeStamp: expect.any(Number),
        detail: { aKey: 'a Value' },
      },
    ]);
  });
};

describe('Dist', () => {
  tests(dist);
});
