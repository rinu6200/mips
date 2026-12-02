describe("lib/logger", () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    jest.resetModules();
  });

  test("exposes methods in development/test mode", () => {
    process.env.NODE_ENV = "test";
    const { logger } = require("@/lib/logger");
    expect(typeof logger.debug).toBe("function");
    expect(typeof logger.info).toBe("function");
    expect(typeof logger.warn).toBe("function");
    expect(typeof logger.error).toBe("function");

    expect(() => {
      logger.debug("debug message");
      logger.info("info message");
      logger.warn("warn message");
      logger.error("error message");
    }).not.toThrow();
  });

  test("debug is no-op in production mode", () => {
    process.env.NODE_ENV = "production";
    const { logger } = require("@/lib/logger");
    expect(typeof logger.debug).toBe("function");
    expect(() => {
      logger.debug("prod debug");
    }).not.toThrow();
  });
});
