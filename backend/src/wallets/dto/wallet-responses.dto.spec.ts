import { abbreviateName } from './wallet-responses.dto';

describe('abbreviateName', () => {
  it.each([
    ['Asha Verma', 'Asha V.'],
    ['Asha Rani Verma', 'Asha V.'],
    ['Asha verma', 'Asha V.'],
    ['Asha', 'Asha'],
    ['आशा वर्मा', 'आशा व.'],
    ['Asha 𝒱erma', 'Asha 𝒱.'],
  ])('shortens %s to %s', (fullName, expected) => {
    expect(abbreviateName(fullName)).toBe(expected);
  });
});
