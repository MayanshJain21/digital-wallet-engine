import { Writable } from 'node:stream';
import { pino } from 'pino';
import { REDACT_OPTIONS, resolveRequestId } from './logger.options';

describe('log redaction', () => {
  it('removes credentials and keeps ordinary fields', () => {
    let output = '';
    const stream = new Writable({
      write(chunk: Buffer, _encoding, done) {
        output += chunk.toString();
        done();
      },
    });

    pino({ redact: REDACT_OPTIONS }, stream).info({
      password: 'leak-1',
      user: { email: 'user@example.com', passwordHash: 'leak-2' },
      req: {
        headers: { authorization: 'Bearer leak-3', cookie: 'refresh=leak-4', host: 'localhost' },
        body: { refreshToken: 'leak-5' },
      },
      res: { headers: { 'set-cookie': ['refresh=leak-6'] } },
      err: {
        parameters: ['leak-7'],
        detail: 'Key (email)=(leak-8) already exists.',
        driverError: { detail: 'Key (email)=(leak-9) already exists.' },
      },
    });

    expect(output).not.toContain('leak-');
    expect(output).toContain('[REDACTED]');
    expect(output).toContain('user@example.com');
  });
});

describe('resolveRequestId', () => {
  it('keeps a well-formed caller ID', () => {
    expect(resolveRequestId('client-request-1')).toBe('client-request-1');
  });

  it.each([undefined, '', 'short', 'has spaces in it', 'line\nbreak-injection', 'x'.repeat(65)])(
    'generates a new ID instead of using %j',
    (header) => {
      expect(resolveRequestId(header)).toMatch(/^[0-9a-f-]{36}$/);
    },
  );
});
