import { BadRequestException } from '@nestjs/common';
import { LoginRequestSchema } from '@hr/shared';
import { ZodValidationPipe } from './zod-validation.pipe';

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(LoginRequestSchema);

  it('returns the parsed value, applying schema transforms', () => {
    expect(pipe.transform({ email: '  Asha.Patil@Example.com ', password: 'x' })).toEqual({
      email: 'asha.patil@example.com',
      password: 'x',
    });
  });

  it('throws 400 with field-level issues', () => {
    try {
      pipe.transform({ email: 'not-an-email' });
      fail('expected an exception');
    } catch (err) {
      expect(err).toBeInstanceOf(BadRequestException);
      const body = (err as BadRequestException).getResponse() as { issues: { path: string }[] };
      expect(body.issues.map((i) => i.path).sort()).toEqual(['email', 'password']);
    }
  });
});
