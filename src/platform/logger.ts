/**
 * src/platform/logger.ts
 * REQ-LOG-001: Data Management - Logging (middleware diagram).
 *
 * Structured JSON-lines logger. One line per event, machine-parseable,
 * ready for Cloud Logging (which ingests stdout JSON natively on
 * Cloud Run / Cloud Functions). No external dependency.
 *
 * LOG_LEVEL env: debug | info | warn | error (default info).
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

export class Logger {
  private readonly threshold: number;

  constructor(private readonly component: string, level?: LogLevel) {
    const env = (process.env.LOG_LEVEL ?? 'info') as LogLevel;
    const chosen = level ?? (LEVEL_RANK[env] !== undefined ? env : 'info');
    this.threshold = LEVEL_RANK[chosen];
  }

  private emit(
    level: LogLevel,
    message: string,
    fields?: Record<string, unknown>,
  ): void {
    if (LEVEL_RANK[level] < this.threshold) return;
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      component: this.component,
      message,
      ...fields,
    });
    if (level === 'error') process.stderr.write(line + '\n');
    else process.stdout.write(line + '\n');
  }

  debug(msg: string, fields?: Record<string, unknown>): void {
    this.emit('debug', msg, fields);
  }
  info(msg: string, fields?: Record<string, unknown>): void {
    this.emit('info', msg, fields);
  }
  warn(msg: string, fields?: Record<string, unknown>): void {
    this.emit('warn', msg, fields);
  }
  error(msg: string, fields?: Record<string, unknown>): void {
    this.emit('error', msg, fields);
  }

  child(sub: string): Logger {
    return new Logger(`${this.component}.${sub}`);
  }
}
