import { PasswordService } from './password.service';

describe('PasswordService', () => {
  const passwords = new PasswordService();

  it('uses salted Argon2id with the recommended parameters', async () => {
    const [first, second] = [
      await passwords.hash('correct horse battery'),
      await passwords.hash('correct horse battery'),
    ];

    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,(t=2,p=1|p=1,t=2)\$/);
    expect(first).not.toContain('correct horse');
    expect(first).not.toBe(second);
  });

  it('accepts only the right password', async () => {
    const stored = await passwords.hash('correct horse battery');

    expect(await passwords.verify(stored, 'correct horse battery')).toBe(true);
    expect(await passwords.verify(stored, 'Correct horse battery')).toBe(false);
  });

  it('rejects every password when the account does not exist', async () => {
    expect(await passwords.verify(undefined, 'anything')).toBe(false);
  });
});
