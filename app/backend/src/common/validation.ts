import { ValidationPipe } from '@nestjs/common';

// Strips properties without a validation decorator, so a request body can only reach the
// columns its DTO names. `transform` stays off: handlers convert params with their own pipes.
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({ whitelist: true });
}
