declare global {
  namespace Express {
    interface Request {
      /** Validated/parsed request parts produced by the validate middleware. */
      validated?: {
        params?: unknown;
        query?: unknown;
        body?: unknown;
      };
      /** Present only when a valid server-side session cookie was supplied. */
      auth?: {
        sessionId: string;
        rawSessionToken: string;
        user: import('../auth/authService.js').UserWithRoles;
      };
    }
  }
}

export {};
