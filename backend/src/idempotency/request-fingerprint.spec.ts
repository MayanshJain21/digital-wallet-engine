import { fingerprintRequest } from './request-fingerprint';

describe('fingerprintRequest', () => {
  it('ignores property order', () => {
    expect(fingerprintRequest({ amount: '100', currency: 'INR' })).toBe(
      fingerprintRequest({ currency: 'INR', amount: '100' }),
    );
  });

  it('distinguishes values, names and boundaries', () => {
    const fingerprints = [
      { a: '1', b: '2' },
      { a: '2', b: '1' },
      { a: '12', b: '' },
      { a: '1","b":"2' },
      { a: '1' },
    ].map((request) => fingerprintRequest(request as Record<string, string>));

    expect(new Set(fingerprints).size).toBe(fingerprints.length);
    expect(fingerprints[0]).toMatch(/^[0-9a-f]{64}$/);
  });
});
