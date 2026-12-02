import { logger, measureTime, getHealthStatus } from '../monitoring';

describe('monitoring utils', () => {
  const originalEnv = process.env.NODE_ENV;
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    logSpy.mockRestore();
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  describe('logger', () => {
    it('logs info in dev mode', () => {
      logger.info('Test info message', { extra: 'data' }, 'u123', '127.0.0.1');
      expect(logSpy).toHaveBeenCalledWith('ℹ️', 'Test info message', { extra: 'data' });
    });

    it('logs warn in dev mode', () => {
      logger.warn('Test warn message', { foo: 'bar' });
      expect(warnSpy).toHaveBeenCalledWith('⚠️ Test warn message', { foo: 'bar' });
    });

    it('logs error in dev mode', () => {
      const err = new Error('Test err');
      logger.error('Test error message', err);
      expect(errorSpy).toHaveBeenCalledWith('❌ Test error message', err);
    });

    it('formats log as JSON in production mode', () => {
      (logger as any).isDevelopment = false;
      try {
        logger.info('Prod info', { secret: 1 });
        expect(logSpy).toHaveBeenCalled();
        const callArg = logSpy.mock.calls[0][0];
        expect(callArg).toContain('"level":"info"');
        expect(callArg).toContain('"message":"Prod info"');

        logger.warn('Prod warn', { alert: true });
        expect(warnSpy).toHaveBeenCalled();

        logger.error('Prod error', new Error('Boom'));
        expect(errorSpy).toHaveBeenCalled();
      } finally {
        (logger as any).isDevelopment = true;
      }
    });
  });

  describe('measureTime', () => {
    it('measures time and returns result on success', async () => {
      const fn = jest.fn().mockResolvedValue('success-result');
      const res = await measureTime('testOperation', fn);
      expect(res).toBe('success-result');
      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('testOperation completed in'));
    });

    it('logs error and rethrows on failure', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('Operation Failed'));
      await expect(measureTime('failOperation', fn)).rejects.toThrow('Operation Failed');
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('failOperation failed after'),
        expect.anything()
      );
    });
  });

  describe('getHealthStatus', () => {
    it('returns healthy when heapUsed is low', () => {
      const spy = jest.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
      } as any);

      const status = getHealthStatus();
      expect(status.status).toBe('healthy');
      expect(status.services.memory).toBe('ok');
      spy.mockRestore();
    });

    it('returns degraded when heapUsed is between 500MB and 1000MB', () => {
      const spy = jest.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 600 * 1024 * 1024,
      } as any);

      const status = getHealthStatus();
      expect(status.status).toBe('degraded');
      expect(status.services.memory).toBe('warning');
      spy.mockRestore();
    });

    it('returns unhealthy when heapUsed exceeds 1000MB', () => {
      const spy = jest.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 1200 * 1024 * 1024,
      } as any);

      const status = getHealthStatus();
      expect(status.status).toBe('unhealthy');
      expect(status.services.memory).toBe('critical');
      spy.mockRestore();
    });
  });
});

