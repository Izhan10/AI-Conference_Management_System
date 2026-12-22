import type { Request, RequestHandler } from 'express';
import type { AppConfig } from '../config/env.js';
import { AppError } from '../http/errors.js';
import type { AuthService, AuthenticatedSession } from './authService.js';
import { constantTimeEqual, csrfTokenForSession } from './crypto.js';
import { clearAuthCookieOptions } from './session.js';

export const sessionFromRequest = (req: Request): AuthenticatedSession => {
  if (!req.auth) {
    throw new AppError(401, 'AUTH_REQUIRED', 'Authentication is required.');
  }
  return {
    sessionId: req.auth.sessionId,
    rawToken: req.auth.rawSessionToken,
    user: req.auth.user,
  };
};

export const isCsrfValid = (req: Request, config: AppConfig): boolean => {
  if (!req.auth) return false;
  const headerValue = req.header('x-csrf-token');
  const cookieValue = req.cookies?.[config.cookieNames.csrf];
  if (typeof headerValue !== 'string' || typeof cookieValue !== 'string') return false;
  const expected = csrfTokenForSession(config.authSecret, req.auth.rawSessionToken);
  return (
    constantTimeEqual(headerValue, expected) &&
    constantTimeEqual(cookieValue, expected)
  );
};

/**
 * Reads the opaque session cookie, validates the hashed session record and
 * attaches the authenticated user. Invalid or expired cookies are cleared.
 */
export const attachAuth = (service: AuthService, config: AppConfig): RequestHandler => (
  req,
  res,
  next
) => {
  const rawToken = req.cookies?.[config.cookieNames.session];
  if (typeof rawToken !== 'string' || rawToken.length === 0) {
    next();
    return;
  }

  void service
    .validateSession(rawToken)
    .then((session) => {
      if (session) {
        req.auth = {
          sessionId: session.sessionId,
          rawSessionToken: session.rawToken,
          user: session.user,
        };
      } else {
        res.clearCookie(config.cookieNames.session, clearAuthCookieOptions(config, true));
        res.clearCookie(config.cookieNames.csrf, clearAuthCookieOptions(config, false));
      }
      next();
    })
    .catch(next);
};

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(new AppError(401, 'AUTH_REQUIRED', 'Authentication is required.'));
    return;
  }
  next();
};

export const requireCsrf = (config: AppConfig): RequestHandler => (req, _res, next) => {
  if (!isCsrfValid(req, config)) {
    next(
      new AppError(
        403,
        'CSRF_INVALID',
        'The security token is missing or invalid. Refresh the page and try again.'
      )
    );
    return;
  }
  next();
};
