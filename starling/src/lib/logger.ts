type LogMethod = (...args: unknown[]) => void

const isProduction = process.env.NODE_ENV === 'production'

function getMethod(method: 'debug' | 'info' | 'warn' | 'error'): LogMethod {
  if (isProduction && method === 'debug') {
    return () => {}
  }
  return console[method].bind(console)
}

export const logger = {
  debug: getMethod('debug'),
  info: getMethod('info'),
  warn: getMethod('warn'),
  error: getMethod('error'),
}

