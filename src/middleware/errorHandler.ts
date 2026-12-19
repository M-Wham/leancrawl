import type { Request, Response, NextFunction } from 'express';
import type { ErrorResponse } from '../types/index.js';

export function errorHandler(
  err: Error & { statusCode?: number },
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const statusCode = err.statusCode ?? 500;
  if (statusCode === 500) console.error(err);
  const body: ErrorResponse = {
    error: statusCode === 500 ? 'Internal Server Error' : err.name,
    message: statusCode === 500 ? 'An unexpected error occurred' : err.message,
    statusCode,
  };
  res.status(statusCode).json(body);
}
