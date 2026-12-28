import { MAX_AMOUNT_PAISE, paiseTransformer, parseAmountPaise } from './paise';

describe('parseAmountPaise', () => {
  it.each([
    ['1', 1n],
    ['50000', 50_000n],
    [MAX_AMOUNT_PAISE.toString(), MAX_AMOUNT_PAISE],
  ])('accepts %s', (input, expected) => {
    expect(parseAmountPaise(input)).toBe(expected);
  });

  it.each([
    0,
    100,
    null,
    undefined,
    '',
    '0',
    '-1',
    '+1',
    '01',
    '1.5',
    '1e3',
    ' 1',
    '1\n',
    '0x10',
    '१',
    (MAX_AMOUNT_PAISE + 1n).toString(),
    '9'.repeat(30),
  ])('rejects %j', (input) => {
    expect(() => parseAmountPaise(input)).toThrow(RangeError);
  });
});

describe('paiseTransformer', () => {
  it('round-trips values that a JavaScript number cannot represent', () => {
    const value = 9_007_199_254_740_993n;

    expect(paiseTransformer.to(value)).toBe('9007199254740993');
    expect(paiseTransformer.from('9007199254740993')).toBe(value);
  });

  it('keeps undefined so that column defaults apply', () => {
    expect(paiseTransformer.to(undefined)).toBeUndefined();
  });
});
