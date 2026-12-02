/**
 * Logging utilities for Graph API operations
 */

export enum LogLevel {
  INFO = 'info',
  WARN = 'warn', 
  ERROR = 'error',
  DEBUG = 'debug'
}

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  data?: any;
  userId?: string;
  operation?: string;
}

class Logger {
  private logs: LogEntry[] = [];
  private maxLogs: number = 100;

  log(level: LogLevel, message: string, data?: any, userId?: string, operation?: string) {
    const logEntry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      data,
      userId,
      operation
    };

    this.logs.push(logEntry);

    // Keep only the most recent logs
    if (this.logs.length > this.maxLogs) {
      this.logs = this.logs.slice(-this.maxLogs);
    }

    // Console output for development
    if (process.env.NODE_ENV === 'development') {
      const logMethod = level === LogLevel.ERROR ? console.error :
                       level === LogLevel.WARN ? console.warn :
                       level === LogLevel.DEBUG ? console.debug :
                       console.log;
      
      logMethod(`[${level.toUpperCase()}] ${message}`, data || '');
    }

    // In production, you might want to send logs to a service like Azure Application Insights
    if (process.env.NODE_ENV === 'production' && level === LogLevel.ERROR) {
      this.sendToLoggingService(logEntry);
    }
  }

  info(message: string, data?: any, userId?: string, operation?: string) {
    this.log(LogLevel.INFO, message, data, userId, operation);
  }

  warn(message: string, data?: any, userId?: string, operation?: string) {
    this.log(LogLevel.WARN, message, data, userId, operation);
  }

  error(message: string, data?: any, userId?: string, operation?: string) {
    this.log(LogLevel.ERROR, message, data, userId, operation);
  }

  debug(message: string, data?: any, userId?: string, operation?: string) {
    this.log(LogLevel.DEBUG, message, data, userId, operation);
  }

  getLogs(): LogEntry[] {
    return [...this.logs];
  }

  getErrorLogs(): LogEntry[] {
    return this.logs.filter(log => log.level === LogLevel.ERROR);
  }

  clearLogs() {
    this.logs = [];
  }

  private async sendToLoggingService(logEntry: LogEntry) {
    // Implement your production logging service here
    // For example, Azure Application Insights, LogRocket, etc.
    try {
      // Example implementation for Azure Application Insights
      // appInsights.trackException({ exception: new Error(logEntry.message), properties: logEntry.data });
    } catch (error) {
      /* istanbul ignore next */
      console.error('Failed to send log to service:', error);
    }
  }
}

export const logger = new Logger();

/**
 * Error handling utilities
 */
export class GraphApiError extends Error {
  public readonly code?: string;
  public readonly statusCode?: number;
  public readonly operation?: string;
  public readonly userId?: string;

  constructor(message: string, code?: string, statusCode?: number, operation?: string, userId?: string) {
    super(message);
    this.name = 'GraphApiError';
    this.code = code;
    this.statusCode = statusCode;
    this.operation = operation;
    this.userId = userId;
  }
}

/**
 * Parse Graph API errors and convert them to user-friendly messages
 */
export function parseGraphError(error: any, operation?: string, userId?: string): GraphApiError {
  let message = 'An unexpected error occurred';
  let code = 'UNKNOWN_ERROR';
  let statusCode: number | undefined;

  if (error?.code) {
    code = error.code;
    
    switch (error.code) {
      case 'Request_ResourceNotFound':
        message = 'The requested resource was not found';
        break;
      case 'Authorization_RequestDenied':
        message = 'Access denied. Please ensure you have the necessary permissions';
        break;
      case 'Directory_ExpectedError':
        message = 'A directory service error occurred';
        break;
      case 'Request_BadRequest':
        message = 'Invalid request parameters';
        break;
      case 'Authentication_MissingOrMalformed':
        message = 'Authentication token is missing or invalid';
        break;
      case 'Throttled':
        message = 'Too many requests. Please try again later';
        break;
      default:
        message = error.message || message;
    }
  } else if (error?.message) {
    message = error.message;
  }

  if (error?.status || error?.statusCode) {
    statusCode = error.status || error.statusCode;
  }

  const graphError = new GraphApiError(message, code, statusCode, operation, userId);
  
  // Log the error
  logger.error(`Graph API Error in ${operation || 'unknown operation'}`, {
    code,
    statusCode,
    originalError: error,
    userId
  }, userId, operation);

  return graphError;
}

/**
 * Retry wrapper for Graph API operations
 */
export async function withRetry<T>(
  operation: () => Promise<T>,
  maxRetries: number = 3,
  delayMs: number = 1000,
  operationName?: string
): Promise<T> {
  let lastError: any;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error: any) {
      lastError = error;
      
      // Don't retry on authentication or authorization errors
      if (error?.code === 'Authorization_RequestDenied' || 
          error?.code === 'Authentication_MissingOrMalformed') {
        break;
      }

      // Don't retry on the last attempt
      if (attempt === maxRetries) {
        break;
      }

      logger.warn(`Attempt ${attempt} failed for ${operationName || 'operation'}, retrying...`, {
        error: error?.message,
        attempt,
        maxRetries
      });

      // Wait before retrying (with exponential backoff)
      await new Promise(resolve => setTimeout(resolve, delayMs * attempt));
    }
  }

  throw parseGraphError(lastError, operationName);
}