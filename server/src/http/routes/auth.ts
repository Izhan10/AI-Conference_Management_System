import { Router, type Request, type RequestHandler, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { AuthService, AuthRequestContext } from '../../auth/authService.js';
import {
  attachAuth,
  isCsrfValid,
  requireAuth,
  requireCsrf,
  sessionFromRequest,
} from '../../auth/middleware.js';
import type { OAuthProviderName, OAuthService } from '../../auth/oauthService.js';
import {
  authCookieOptions,
  clearAuthCookieOptions,
  clearSessionCookies,
  setSessionCookies,
} from '../../auth/session.js';
import { AppError } from '../errors.js';
import { validate } from '../middleware/validate.js';
import { sendData } from '../respond.js';

export interface AuthRouterDependencies {
  config: AppConfig;
  authService: AuthService;
  oauthService: OAuthService;
}

const OAUTH_COOKIE_PATH = '/api/v1/auth/oauth';

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128, 'Password must be at most 128 characters.');
const tokenSchema = z
  .string()
  .trim()
  .min(20)
  .max(300)
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid token format.');
const totpCodeSchema = z.string().regex(/^\d{6}$/, 'Enter the 6-digit verification code.');
const interestsSchema = z
  .array(z.string().trim().min(1).max(80))
  .max(30, 'At most 30 interests are allowed.');

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: emailSchema,
  password: passwordSchema,
  affiliation: z.string().trim().max(200).optional(),
  country: z.string().trim().max(100).optional(),
  interests: interestsSchema.max(20).optional(),
});

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

const twoFactorVerifySchema = z
  .object({
    code: totpCodeSchema.optional(),
    recoveryCode: z.string().trim().min(6).max(40).optional(),
  })
  .refine((value) => Boolean(value.code) !== Boolean(value.recoveryCode), {
    message: 'Provide either a verification code or a recovery code.',
  });

const resendSchema = z.object({ email: emailSchema });
const verifyEmailSchema = z.object({
  email: emailSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
});
const forgotSchema = z.object({ email: emailSchema });
const resetSchema = z.object({ token: tokenSchema, newPassword: passwordSchema });
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});
const profileSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  affiliation: z.string().trim().max(200).optional(),
  country: z.string().trim().max(100).optional(),
  interests: interestsSchema.optional(),
  coiInstitutions: interestsSchema.optional(),
  orcid: z
    .union([z.literal(''), z.null(), z.string().trim().regex(/^\d{4}-\d{4}-\d{4}-\d{3}[\dXx]$/)])
    .optional(),
  bio: z.union([z.literal(''), z.null(), z.string().trim().max(2000)]).optional(),
  avatarUrl: z
    .union([z.literal(''), z.null(), z.string().trim().url().max(500)])
    .optional(),
});
const enableTwoFactorSchema = z.object({ code: totpCodeSchema });
const disableTwoFactorSchema = z.object({
  password: z.string().min(1).max(128),
  code: z.string().trim().min(6).max(40),
});
const sessionParamsSchema = z.object({ id: z.string().uuid() });
const providerSchema = z.object({ provider: z.string().trim().toLowerCase() });
const oauthCallbackQuerySchema = z.object({
  code: z.string().max(4096).optional(),
  state: z.string().max(512).optional(),
  error: z.string().max(256).optional(),
});

const contextOf = (req: Request): AuthRequestContext => ({
  ip: req.ip ?? req.socket.remoteAddress ?? 'unknown',
  userAgent: req.header('user-agent') ?? undefined,
});

const bodyOf = <T>(req: Request): T => req.validated?.body as T;
const paramsOf = <T>(req: Request): T => req.validated?.params as T;
const queryOf = <T>(req: Request): T => req.validated?.query as T;

const setOAuthStateCookie = (res: Response, config: AppConfig, value: string, maxAgeMs: number) => {
  res.cookie(config.cookieNames.oauthState, value, {
    ...authCookieOptions(config, maxAgeMs, true),
    path: OAUTH_COOKIE_PATH,
  });
};

const clearOAuthStateCookie = (res: Response, config: AppConfig) => {
  res.clearCookie(config.cookieNames.oauthState, {
    ...clearAuthCookieOptions(config, true),
    path: OAUTH_COOKIE_PATH,
  });
};

const parseProvider = (raw: string): OAuthProviderName => {
  if (raw === 'google' || raw === 'microsoft') return raw;
  throw new AppError(404, 'OAUTH_PROVIDER_UNKNOWN', 'Unknown sign-in provider.');
};

const errorCodeOf = (error: unknown): string => {
  if (error instanceof AppError) return error.code;
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return (error as { code: string }).code.slice(0, 64);
  }
  return 'OAUTH_CALLBACK_FAILED';
};

export const createAuthRouter = ({
  config,
  authService,
  oauthService,
}: AuthRouterDependencies): Router => {
  const router = Router();
  const authWindowMs = 15 * 60 * 1000;

  const authRateLimit = (limit: number): RequestHandler =>
    rateLimit({
      windowMs: authWindowMs,
      limit,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, _res, next) => {
        next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.'));
      },
    });

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });
  router.use(attachAuth(authService, config));

  router.post(
    '/register',
    authRateLimit(10),
    validate({ body: registerSchema }),
    async (req, res) => {
      const result = await authService.register(bodyOf(req), contextOf(req));
      // Registration never creates a session: the account must verify its
      // e-mail address before signing in.
      sendData(
        res,
        {
          user: result.user,
          verificationRequired: result.verificationRequired,
          verificationExpiresInSeconds: result.verificationExpiresInSeconds,
          resendAvailableInSeconds: result.resendAvailableInSeconds,
        },
        201
      );
    }
  );

  router.post(
    '/login',
    authRateLimit(20),
    validate({ body: loginSchema }),
    async (req, res) => {
      const result = await authService.login(bodyOf(req), contextOf(req));
      if (result.requiresTwoFactor && result.challenge) {
        const maxAge = Math.max(0, result.challenge.expiresAt.getTime() - Date.now());
        res.cookie(
          config.cookieNames.twoFactor,
          result.challenge.rawToken,
          authCookieOptions(config, maxAge, true)
        );
        sendData(res, {
          requiresTwoFactor: true,
          expiresAt: result.challenge.expiresAt.toISOString(),
        });
        return;
      }

      if (!result.session || !result.user) {
        throw new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
      }
      setSessionCookies(res, config, result.session);
      sendData(res, { requiresTwoFactor: false, user: result.user });
    }
  );

  router.post(
    '/two-factor/verify',
    authRateLimit(20),
    validate({ body: twoFactorVerifySchema }),
    async (req, res) => {
      const challengeToken = req.cookies?.[config.cookieNames.twoFactor];
      if (typeof challengeToken !== 'string' || challengeToken.length === 0) {
        throw new AppError(
          401,
          'TWO_FACTOR_CHALLENGE_INVALID',
          'Your verification session is invalid or has expired. Please sign in again.'
        );
      }
      try {
        const result = await authService.verifyTwoFactor(
          challengeToken,
          bodyOf(req),
          contextOf(req)
        );
        setSessionCookies(res, config, result.session);
        sendData(res, { requiresTwoFactor: false, user: result.user });
      } catch (error) {
        const code = errorCodeOf(error);
        if (
          code === 'TWO_FACTOR_CHALLENGE_INVALID' ||
          code === 'TWO_FACTOR_LOCKED'
        ) {
          res.clearCookie(config.cookieNames.twoFactor, clearAuthCookieOptions(config, true));
        }
        throw error;
      }
    }
  );

  router.post(
    '/email/verify',
    authRateLimit(20),
    validate({ body: verifyEmailSchema }),
    async (req, res) => {
      const { email, code } = bodyOf<{ email: string; code: string }>(req);
      const result = await authService.verifyEmail({ email, code }, contextOf(req));
      sendData(res, { verified: true, user: result.user });
    }
  );

  router.post(
    '/email/resend',
    authRateLimit(5),
    validate({ body: resendSchema }),
    async (req, res) => {
      const { email } = bodyOf<{ email: string }>(req);
      const result = await authService.resendVerification(email, contextOf(req));
      sendData(
        res,
        {
          message:
            'If that account exists and is not yet verified, a new verification code has been sent.',
          retryAfterSeconds: result.retryAfterSeconds,
        },
        202
      );
    }
  );

  router.post(
    '/password/forgot',
    authRateLimit(5),
    validate({ body: forgotSchema }),
    async (req, res) => {
      const { email } = bodyOf<{ email: string }>(req);
      await authService.requestPasswordReset(email, contextOf(req));
      sendData(
        res,
        {
          message:
            'If an account exists for that e-mail address, a password reset link has been sent.',
        },
        202
      );
    }
  );

  router.post(
    '/password/reset',
    authRateLimit(10),
    validate({ body: resetSchema }),
    async (req, res) => {
      const { token, newPassword } = bodyOf<{ token: string; newPassword: string }>(req);
      const result = await authService.resetPassword(token, newPassword, contextOf(req));
      sendData(res, result);
    }
  );

  router.get('/me', requireAuth, async (req, res) => {
    const user = await authService.getUser(sessionFromRequest(req).user.id);
    if (!user) {
      throw new AppError(401, 'AUTH_REQUIRED', 'Authentication is required.');
    }
    sendData(res, { user });
  });

  router.patch(
    '/me',
    requireAuth,
    requireCsrf(config),
    authRateLimit(30),
    validate({ body: profileSchema }),
    async (req, res) => {
      const result = await authService.updateProfile(
        sessionFromRequest(req),
        bodyOf(req),
        contextOf(req)
      );
      sendData(res, { user: result.user });
    }
  );

  router.post(
    '/password/change',
    requireAuth,
    requireCsrf(config),
    authRateLimit(10),
    validate({ body: changePasswordSchema }),
    async (req, res) => {
      const { currentPassword, newPassword } = bodyOf<{
        currentPassword: string;
        newPassword: string;
      }>(req);
      const result = await authService.changePassword(
        sessionFromRequest(req),
        currentPassword,
        newPassword,
        contextOf(req)
      );
      sendData(res, result);
    }
  );

  router.post('/logout', authRateLimit(30), async (req, res) => {
    if (req.auth) {
      if (!isCsrfValid(req, config)) {
        throw new AppError(
          403,
          'CSRF_INVALID',
          'The security token is missing or invalid. Refresh the page and try again.'
        );
      }
      await authService.logout(req.auth.sessionId, req.auth.user, contextOf(req));
    }
    clearSessionCookies(res, config);
    res.clearCookie(config.cookieNames.twoFactor, clearAuthCookieOptions(config, true));
    sendData(res, { loggedOut: true });
  });

  router.post(
    '/2fa/setup',
    requireAuth,
    requireCsrf(config),
    authRateLimit(10),
    async (req, res) => {
      const result = await authService.startTwoFactorSetup(
        sessionFromRequest(req),
        contextOf(req)
      );
      sendData(res, result);
    }
  );

  router.post(
    '/2fa/enable',
    requireAuth,
    requireCsrf(config),
    authRateLimit(10),
    validate({ body: enableTwoFactorSchema }),
    async (req, res) => {
      const { code } = bodyOf<{ code: string }>(req);
      const result = await authService.enableTwoFactor(
        sessionFromRequest(req),
        code,
        contextOf(req)
      );
      sendData(res, result);
    }
  );

  router.post(
    '/2fa/disable',
    requireAuth,
    requireCsrf(config),
    authRateLimit(10),
    validate({ body: disableTwoFactorSchema }),
    async (req, res) => {
      const { password, code } = bodyOf<{ password: string; code: string }>(req);
      const result = await authService.disableTwoFactor(
        sessionFromRequest(req),
        password,
        code,
        contextOf(req)
      );
      sendData(res, result);
    }
  );

  router.get('/sessions', requireAuth, authRateLimit(60), async (req, res) => {
    const sessions = await authService.listSessions(sessionFromRequest(req));
    sendData(res, { sessions });
  });

  router.post(
    '/sessions/revoke-others',
    requireAuth,
    requireCsrf(config),
    authRateLimit(10),
    async (req, res) => {
      const result = await authService.revokeOtherSessions(
        sessionFromRequest(req),
        contextOf(req)
      );
      sendData(res, result);
    }
  );

  router.delete(
    '/sessions/:id',
    requireAuth,
    requireCsrf(config),
    authRateLimit(20),
    validate({ params: sessionParamsSchema }),
    async (req, res) => {
      const { id } = paramsOf<{ id: string }>(req);
      const result = await authService.revokeSession(
        sessionFromRequest(req),
        id,
        contextOf(req)
      );
      if (result.revokedCurrent) {
        clearSessionCookies(res, config);
      }
      sendData(res, result);
    }
  );

  router.get(
    '/oauth/:provider',
    authRateLimit(20),
    validate({ params: providerSchema }),
    (req, res) => {
      const provider = parseProvider(paramsOf<{ provider: string }>(req).provider);
      const started = oauthService.begin(provider);
      setOAuthStateCookie(res, config, started.stateCookieValue, started.stateCookieMaxAgeMs);
      res.redirect(302, started.redirectUrl);
    }
  );

  router.get(
    '/oauth/:provider/callback',
    authRateLimit(30),
    validate({ params: providerSchema, query: oauthCallbackQuerySchema }),
    async (req, res) => {
      const providerParam = paramsOf<{ provider: string }>(req).provider;
      const query = queryOf<{ code?: string; state?: string; error?: string }>(req);
      const stateCookie = req.cookies?.[config.cookieNames.oauthState];
      clearOAuthStateCookie(res, config);

      const loginError = (code: string) => {
        res.redirect(302, `${config.appUrl}/#/login?oauth_error=${encodeURIComponent(code)}`);
      };

      let provider: OAuthProviderName;
      try {
        provider = parseProvider(providerParam);
      } catch {
        loginError('OAUTH_PROVIDER_UNKNOWN');
        return;
      }

      try {
        const result = await oauthService.complete(
          provider,
          {
            code: query.code,
            state: query.state,
            error: query.error,
            stateCookie: typeof stateCookie === 'string' ? stateCookie : undefined,
          },
          contextOf(req)
        );

        if (result.status === 'verification_required') {
          const verificationQuery = new URLSearchParams({
            email: result.email,
            sent: '1',
          });
          res.redirect(
            302,
            `${config.appUrl}/#/verify-email?${verificationQuery.toString()}`
          );
          return;
        }

        if (result.requiresTwoFactor && result.challenge) {
          const maxAge = Math.max(0, result.challenge.expiresAt.getTime() - Date.now());
          res.cookie(
            config.cookieNames.twoFactor,
            result.challenge.rawToken,
            authCookieOptions(config, maxAge, true)
          );
          res.redirect(302, `${config.appUrl}/#/two-factor`);
          return;
        }

        if (!result.session) {
          loginError('OAUTH_CALLBACK_FAILED');
          return;
        }
        setSessionCookies(res, config, result.session);
        res.redirect(302, `${config.appUrl}/#/login?oauth=success`);
      } catch (error) {
        const code = errorCodeOf(error);
        req.log?.warn(
          { code, provider, requestId: req.id },
          'OAuth callback did not complete'
        );
        // Only expose safe, actionable flow errors. Provider/account failures
        // collapse into a generic code so details cannot be enumerated.
        const callbackError =
          code === 'OAUTH_NOT_CONFIGURED' ||
          code === 'OAUTH_STATE_INVALID' ||
          code === 'OAUTH_DENIED'
            ? code
            : 'OAUTH_FAILED';
        loginError(callbackError);
      }
    }
  );

  return router;
};
