import { Router, type Request } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { AuthRequestContext, AuthService } from '../../auth/authService.js';
import { setSessionCookies } from '../../auth/session.js';
import { AppError } from '../errors.js';
import { validate } from '../middleware/validate.js';
import { sendData } from '../respond.js';
import { isLoopbackRequest } from './mailOutbox.js';

const switchUserSchema = z.object({ userId: z.string().uuid() });
const REMOTE_TEST_ACCOUNT_DOMAIN = '@aicms.local';
const isRemoteTestAccount = (email: string): boolean =>
  email.trim().toLowerCase().endsWith(REMOTE_TEST_ACCOUNT_DOMAIN);

const contextOf = (req: Request): AuthRequestContext => ({
  ip: req.ip ?? req.socket.remoteAddress ?? 'unknown',
  userAgent: req.header('user-agent') ?? undefined,
});

/**
 * Development-only user switcher. Mounted only when ENABLE_DEV_SWITCHER=true
 * and the app is not running in production; every request must additionally
 * come from this machine. It only issues a normal session for an existing
 * account, so the switched user keeps exactly their own permissions.
 */
export const createDevSwitcherRouter = ({
  config,
  authService,
}: {
  config: AppConfig;
  authService: AuthService;
}): Router => {
  const router = Router();

  router.use((req, _res, next) => {
    if (!isLoopbackRequest(req) && !config.devSwitcherAllowRemote) {
      next(new AppError(404, 'ROUTE_NOT_FOUND', `No API route matches ${req.method} ${req.path}.`));
      return;
    }
    next();
  });

  router.get('/dev/users', async (req, res) => {
    const users = await authService.listSwitchableUsers();
    // Remote access (hosted demo) is restricted to seeded test accounts.
    const visible = isLoopbackRequest(req)
      ? users
      : users.filter((user) => isRemoteTestAccount(user.email));
    sendData(res, { users: visible });
  });

  router.post('/dev/switch-user', validate({ body: switchUserSchema }), async (req, res) => {
    const { userId } = req.validated?.body as { userId: string };
    if (!isLoopbackRequest(req)) {
      const target = await authService.getUser(userId);
      if (!target || !isRemoteTestAccount(target.email)) {
        throw new AppError(404, 'ROUTE_NOT_FOUND', `No API route matches ${req.method} ${req.path}.`);
      }
    }
    const previous = req.auth
      ? {
          sessionId: req.auth.sessionId,
          rawToken: req.auth.rawSessionToken,
          user: req.auth.user,
        }
      : null;

    const result = await authService.devSwitchUser(userId, previous, contextOf(req));
    setSessionCookies(res, config, result.session);
    sendData(res, { user: result.user });
  });

  return router;
};
