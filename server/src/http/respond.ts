import type { Response } from 'express';

export interface ApiMeta {
  requestId?: string;
  [key: string]: unknown;
}

export const sendData = <T>(
  res: Response,
  data: T,
  statusCode = 200,
  meta?: ApiMeta
): Response => {
  const body = meta ? { data, meta } : { data };
  return res.status(statusCode).json(body);
};
