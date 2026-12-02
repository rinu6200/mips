/**
 * Monitoring and logging utilities for production
 */

export interface LogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  data?: any;
  userId?: string;
  ip?: string;
}

class Logger {
  private isDevelopment: boolean;

  constructor() {
    this.isDevelopment = process.env.NODE_ENV !== 'production';
  }

  private formatLog(entry: LogEntry): string {
    return JSON.stringify({
      ...entry,
      timestamp: new Date().toISOString()
    });
  }

  info(message: string, data?: any, userId?: string, ip?: string) {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level: 'info',
      message,
      data: this.isDevelopment ? data : undefined,
      userId,
      ip
    };

    if (this.isDevelopment) {
      console.log('ℹ️', message, data || '');
    } else {
      console.log(this.formatLog(entry));
    }
  }

  warn(message: string, data?: any, userId?: string, ip?: string) {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level: 'warn',
      message,
      data,
      userId,
      ip
    };

    console.warn(this.isDevelopment ? `⚠️ ${message}` : this.formatLog(entry), 
                 this.isDevelopment ? data || '' : '');
  }

  error(message: string, error?: Error | any, userId?: string, ip?: string) {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level: 'error',
      message,
      data: {
        error: error?.message || error,
        stack: this.isDevelopment ? error?.stack : undefined
      },
      userId,
      ip
    };

    console.error(this.isDevelopment ? `❌ ${message}` : this.formatLog(entry),
                  this.isDevelopment ? error : '');
  }
}

export const logger = new Logger();

/**
 * Performance monitoring for API endpoints
 */
export const measureTime = <T>(
  operation: string,
  fn: () => Promise<T>
): Promise<T> => {
  const start = Date.now();
  
  return fn().then(
    result => {
      const duration = Date.now() - start;
      if (process.env.NODE_ENV !== 'production') {
        console.log(`⏱️ ${operation} completed in ${duration}ms`);
      }
      return result;
    },
    error => {
      const duration = Date.now() - start;
      logger.error(`${operation} failed after ${duration}ms`, error);
      throw error;
    }
  );
};

/**
 * Health check utilities
 */
export interface HealthStatus {
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: string;
  services: {
    database: 'ok' | 'error';
    azure: 'ok' | 'error';
    memory: 'ok' | 'warning' | 'critical';
  };
}

export function getHealthStatus(): HealthStatus {
  const memUsage = process.memoryUsage();
  const memUsedMB = memUsage.heapUsed / 1024 / 1024;
  
  let memoryStatus: 'ok' | 'warning' | 'critical' = 'ok';
  if (memUsedMB > 500) memoryStatus = 'warning';
  if (memUsedMB > 1000) memoryStatus = 'critical';

  const services = {
    database: 'ok' as const, // Placeholder - implement actual DB check
    azure: 'ok' as const,    // Placeholder - implement Azure connectivity check
    memory: memoryStatus
  };

  let status: 'healthy' | 'degraded' | 'unhealthy' = 'healthy';
  if (services.memory === 'warning') status = 'degraded';
  if (services.memory === 'critical') status = 'unhealthy';

  return {
    status,
    timestamp: new Date().toISOString(),
    services
  };
}