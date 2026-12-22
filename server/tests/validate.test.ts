import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { requestId } from '../src/http/middleware/requestId.js';
import { validate } from '../src/http/middleware/validate.js';
import { errorHandler } from '../src/http/middleware/errorHandler.js';
import { sendData } from '../src/http/respond.js';

const bodySchema = z.object({
  name: z.string().trim().min(2),
  tags: z.array(z.string()).max(2).optional(),
});

const makeValidationApp = () => {
  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.post(
    '/echo',
    validate({ body: bodySchema }),
    (req, res) => {
      sendData(res, req.validated?.body);
    }
  );
  app.use(errorHandler);
  return app;
};

describe('validation middleware', () => {
  it('stores parsed data in req.validated and strips unknown keys', async () => {
    const response = await request(makeValidationApp())
      .post('/echo')
      .send({ name: '  Ada Lovelace  ', tags: ['ai'], ignored: true });

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ name: 'Ada Lovelace', tags: ['ai'] });
    expect(response.body.data.ignored).toBeUndefined();
  });

  it('returns field errors for invalid input', async () => {
    const response = await request(makeValidationApp())
      .post('/echo')
      .send({ name: 'A', tags: ['one', 'two', 'three'] });

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.fieldErrors.name).toBeDefined();
    expect(response.body.error.fieldErrors.tags).toBeDefined();
    expect(response.body.error.requestId).toBe(response.headers['x-request-id']);
  });
});
