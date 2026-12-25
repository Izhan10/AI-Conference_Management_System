import type { Express } from 'express';
import { FetchIncomingMessage, FetchServerResponse, toFetchResponse, toReqRes } from 'fetch-to-node';
import { loadConfig } from './config/env.js';
import { createLogger } from './config/logger.js';
import { createDatabaseProbe, createPrismaClient } from './db/prisma.js';
import { createApp } from './http/app.js';
import { createMailer } from './services/mailer.js';

/**
 * Express 5's init middleware replaces the request/response prototypes with
 * its own prototypes (inheriting from Node's http module). Splice the
 * fetch-to-node prototypes underneath Express's prototypes so Express helpers
 * and the Fetch-runtime bridge both remain available on the same instance.
 */
const installFetchToNodePrototypes = (application: Express): void => {
  const patch = (appPrototype: object, upstreamPrototype: object): void => {
    const original = Object.getPrototypeOf(appPrototype);
    if (!original) return;
    const bridge = Object.create(upstreamPrototype);
    Object.defineProperties(bridge, Object.getOwnPropertyDescriptors(original));
    Object.setPrototypeOf(appPrototype, bridge);
  };
  patch(application.response as object, FetchServerResponse.prototype);
  patch(application.request as object, FetchIncomingMessage.prototype);
};

/**
 * Web-standard entry point for running the Express API on Neon Functions
 * (a Fetch API runtime). The Express app is created once per isolate so the
 * database and mail connections are reused across requests.
 */
let app: Express | undefined;

const getApp = (): Express => {
  if (app) return app;
  const config = loadConfig();
  const logger = createLogger(config);
  const prisma = createPrismaClient(config.databaseUrl);
  const mailer = createMailer(config);
  const application = createApp({
    config,
    logger,
    prisma,
    mailer,
    checkDatabase: createDatabaseProbe(prisma),
  });
  installFetchToNodePrototypes(application);
  app = application;
  return app;
};

const handler = {
  async fetch(request: Request): Promise<Response> {
    const application = getApp();
    const { req, res } = toReqRes(request);

    // Web Requests do not expose a socket. Provide the minimal socket shape
    // Express/proxy-addr (req.ip, rate limiting) and on-finished (body parsing)
    // read from it; a socket that is not readable makes on-finished treat the
    // request as already finished, so body-parser would skip the body. The
    // address is deliberately not loopback: there is no local machine here,
    // and loopback-only developer routes must not be exposed on the Function.
    Object.defineProperty(req, 'socket', {
      configurable: true,
      value: { remoteAddress: '0.0.0.0', encrypted: true, readable: true, writable: true },
    });

    // body-parser skips requests that have neither a content-length nor a
    // transfer-encoding header. Fetch runtimes may omit both while still
    // providing a body stream, so mark those requests as chunked.
    if (
      request.body !== null &&
      req.headers['content-length'] === undefined &&
      req.headers['transfer-encoding'] === undefined
    ) {
      req.headers['transfer-encoding'] = 'chunked';
    }

    application(req as Parameters<Express>[0], res as Parameters<Express>[1]);
    return toFetchResponse(res);
  },
};

export default handler;
