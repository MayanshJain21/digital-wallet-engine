import { generateTransactionReference } from './transaction-reference';

describe('generateTransactionReference', () => {
  it('creates unique references in the public format', () => {
    const references = Array.from({ length: 1000 }, generateTransactionReference);

    expect(new Set(references).size).toBe(1000);
    for (const reference of references) {
      expect(reference).toMatch(/^TXN-[0-9A-HJKMNP-TV-Z]{16}$/);
    }
  });
});
