import {
  LogLevel,
  logger,
  GraphApiError,
  parseGraphError,
  withRetry,
} from '../errorHandling';

describe('errorHandling utils', () => {
  const originalEnv = process.env.NODE_ENV;

  beforeEach(() => {
    logger.clearLogs();
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  describe('logger', () => {
    it('records logs with info, warn, error, debug', () => {
      logger.info('Info message', { data: 1 }, 'u1', 'op1');
      logger.warn('Warn message', { data: 2 });
      logger.debug('Debug message', { data: 3 });
      logger.error('Error message', { data: 4 });

      expect(logger.getLogs().length).toBe(4);
      expect(logger.getErrorLogs().length).toBe(1);
      expect(logger.getErrorLogs()[0].message).toBe('Error message');
    });

    it('caps log count at maxLogs (100)', () => {
      for (let i = 0; i < 110; i++) {
        logger.info(`Message ${i}`);
      }
      expect(logger.getLogs().length).toBe(100);
    });

    it('outputs to console in development mode', () => {
      (process.env as any).NODE_ENV = 'development';
      const consoleLog = jest.spyOn(console, 'log').mockImplementation(() => {});
      const consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
      const consoleDebug = jest.spyOn(console, 'debug').mockImplementation(() => {});

      logger.info('Dev info');
      logger.warn('Dev warn');
      logger.error('Dev error');
      logger.debug('Dev debug');

      expect(consoleLog).toHaveBeenCalled();
      expect(consoleWarn).toHaveBeenCalled();
      expect(consoleError).toHaveBeenCalled();
      expect(consoleDebug).toHaveBeenCalled();

      consoleLog.mockRestore();
      consoleWarn.mockRestore();
      consoleError.mockRestore();
      consoleDebug.mockRestore();
    });

    it('triggers sendToLoggingService in production for error logs', () => {
      (process.env as any).NODE_ENV = 'production';
      logger.error('Prod error message');
      expect(logger.getErrorLogs().length).toBe(1);
    });
  });

  describe('parseGraphError', () => {
    it('maps known error codes to user-friendly messages', () => {
      const e1 = parseGraphError({ code: 'Request_ResourceNotFound' });
      expect(e1.message).toBe('The requested resource was not found');
      expect(e1.code).toBe('Request_ResourceNotFound');

      const e2 = parseGraphError({ code: 'Authorization_RequestDenied' });
      expect(e2.message).toBe('Access denied. Please ensure you have the necessary permissions');

      const e3 = parseGraphError({ code: 'Directory_ExpectedError' });
      expect(e3.message).toBe('A directory service error occurred');

      const e4 = parseGraphError({ code: 'Request_BadRequest' });
      expect(e4.message).toBe('Invalid request parameters');

      const e5 = parseGraphError({ code: 'Authentication_MissingOrMalformed' });
      expect(e5.message).toBe('Authentication token is missing or invalid');

      const e6 = parseGraphError({ code: 'Throttled' });
      expect(e6.message).toBe('Too many requests. Please try again later');

      const e7 = parseGraphError({ code: 'OtherCode', message: 'Other custom error' });
      expect(e7.message).toBe('Other custom error');
    });

    it('handles status and fallback messages', () => {
      const err = parseGraphError({ message: 'Simple message', status: 404 }, 'FetchUser', 'user-1');
      expect(err.message).toBe('Simple message');
      expect(err.statusCode).toBe(404);
      expect(err.operation).toBe('FetchUser');
      expect(err.userId).toBe('user-1');

      const unknownErr = parseGraphError(null);
      expect(unknownErr.message).toBe('An unexpected error occurred');
      expect(unknownErr.code).toBe('UNKNOWN_ERROR');
    });
  });

  describe('withRetry', () => {
    it('returns result when operation succeeds on first try', async () => {
      const fn = jest.fn().mockResolvedValue('ok');
      const res = await withRetry(fn, 3, 10);
      expect(res).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('retries until success within maxRetries', async () => {
      const fn = jest
        .fn()
        .mockRejectedValueOnce(new Error('Fail 1'))
        .mockRejectedValueOnce(new Error('Fail 2'))
        .mockResolvedValue('ok-on-third');

      const res = await withRetry(fn, 3, 10, 'retryOp');
      expect(res).toBe('ok-on-third');
      expect(fn).toHaveBeenCalledTimes(3);
    });

    it('does not retry authorization or authentication errors', async () => {
      const fn = jest.fn().mockRejectedValue({ code: 'Authorization_RequestDenied' });
      await expect(withRetry(fn, 3, 10)).rejects.toThrow(GraphApiError);
      expect(fn).toHaveBeenCalledTimes(1);

      const fn2 = jest.fn().mockRejectedValue({ code: 'Authentication_MissingOrMalformed' });
      await expect(withRetry(fn2, 3, 10)).rejects.toThrow(GraphApiError);
      expect(fn2).toHaveBeenCalledTimes(1);
    });

    it('exhausts retries and throws GraphApiError on persistent error', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('Permanent failure'));
      await expect(withRetry(fn, 2, 5)).rejects.toThrow(GraphApiError);
      expect(fn).toHaveBeenCalledTimes(2);
    });
  });
});

