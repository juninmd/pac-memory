import pino from 'pino'

const level = process.env.LOG_LEVEL ?? 'info'

// stderr: stdout belongs to command output and, in `mcp`, to the protocol, where any other line breaks the client.
const STDERR = 2

export const logger = process.env.NODE_ENV !== 'production'
  ? pino({
    level,
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname', destination: STDERR },
    },
  })
  : pino({ level }, pino.destination(STDERR))

export function childLogger(module: string) {
  return logger.child({ module })
}
