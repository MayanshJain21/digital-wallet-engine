import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { argon2id, hash, type HashOptions, verify } from 'argon2';

/** Argon2id parameters recommended by OWASP: 19 MiB of memory, 2 iterations, 1 lane. */
const HASH_OPTIONS: HashOptions = {
  type: argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

@Injectable()
export class PasswordService {
  private readonly decoyHash = this.hash(randomBytes(32).toString('hex'));

  hash(password: string): Promise<string> {
    return hash(password, HASH_OPTIONS);
  }

  /**
   * Without a stored hash, verifies against a decoy so that response time does not reveal
   * whether an account exists.
   */
  async verify(storedHash: string | undefined, password: string): Promise<boolean> {
    const matches = await verify(storedHash ?? (await this.decoyHash), password);
    return storedHash !== undefined && matches;
  }
}
