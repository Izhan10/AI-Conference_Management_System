import { ZodError, type ZodType } from 'zod';
import type { RequestHandler } from 'express';
import { AppError } from '../errors.js';

export interface RequestSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

const toFieldErrors = (error: ZodError): Record<string, string[]> => {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_root';
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return fieldErrors;
};

/**
 * Parses the selected request parts into req.validated. Raw req.body/query are
 * left untouched so later middleware never sees partially transformed input.
 */
export const validate = (schemas: RequestSchemas): RequestHandler => (req, _res, next) => {
  try {
    const parsed: NonNullable<Express.Request['validated']> = { ...(req.validated ?? {}) };
    if (schemas.params) parsed.params = schemas.params.parse(req.params);
    if (schemas.query) parsed.query = schemas.query.parse(req.query);
    if (schemas.body) parsed.body = schemas.body.parse(req.body);
    req.validated = parsed;
    next();
  } catch (error) {
    if (error instanceof ZodError) {
      next(
        new AppError(422, 'VALIDATION_ERROR', 'Request validation failed.', {
          fieldErrors: toFieldErrors(error),
        })
      );
      return;
    }
    next(error);
  }
};
