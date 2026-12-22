import type { ErrorRequestHandler } from 'express';
import { isAppError } from '../errors.js';

import { summariseError } from '../../config/safeError.js';

interface BodyParserError extends Error {
  status?: number;
  type?: string;
}

const bodyParserStatus = (error: BodyParserError): number | undefined => {
  if (error.type === 'entity.too.large') return 413;
  if (error.type === 'entity.parse.failed' || error.type === 'encoding.unsupported') return 400;
  return error.status;
};

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (res.headersSent) {
    req.log?.error(
      { err: summariseError(error), requestId: req.id },
      'Error after response headers were sent'
    );
    res.end();
    return;
  }

  let statusCode = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'An unexpected error occurred.';
  let fieldErrors: Record<string, string[]> | undefined;

  if (isAppError(error)) {
    statusCode = error.statusCode;
    code = error.code;
    message = error.message;
    fieldErrors = error.details?.fieldErrors;
  } else if (typeof error === 'object' && error !== null && 'type' in error) {
    const parsedStatus = bodyParserStatus(error as BodyParserError);
    if (parsedStatus === 413) {
      statusCode = 413;
      code = 'PAYLOAD_TOO_LARGE';
      message = 'The request body is too large.';
    } else if (parsedStatus === 400) {
      statusCode = 400;
      code = 'INVALID_REQUEST_BODY';
      message = 'The request body could not be parsed.';
    }
  }

  if (statusCode >= 500) {
    req.log?.error({ err: summariseError(error), requestId: req.id }, 'Unhandled request error');
  } else {
    req.log?.warn({ code, statusCode, requestId: req.id }, 'Request rejected');
  }

  res.status(statusCode).json({
    error: {
      code,
      message,
      requestId: req.id,
      ...(fieldErrors ? { fieldErrors } : {}),
    },
  });
};
