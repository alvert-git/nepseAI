import fs from 'node:fs';
import path from 'node:path';

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

const LOG_TO_FILE = process.env.LOG_TO_FILE !== 'false';
const LOG_DIR = path.resolve(process.cwd(), process.env.LOG_DIR || 'logs');
const LOG_LEVEL = (process.env.LOG_LEVEL || 'INFO').toUpperCase() as LogLevel;

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  DEBUG: 10,
  INFO: 20,
  WARN: 30,
  ERROR: 40,
};

let logDirReady = false;

function ensureLogDir(): void {
  if (!LOG_TO_FILE || logDirReady) return;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    logDirReady = true;
  } catch {
    // Ignore file logging failure in read-only environments
  }
}

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const redactedKeys = new Set([
    'password',
    'passwordHash',
    'pin',
    'pinHash',
    'token',
    'geminiApiKey',
    'authorization',
  ]);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (redactedKeys.has(k)) {
      out[k] = '[REDACTED]';
    } else if (v instanceof Error) {
      out[k] = { message: v.message, stack: v.stack };
    } else {
      out[k] = v;
    }
  }
  return out;
}

function writeLog(
  level: LogLevel,
  scope: string,
  message: string,
  meta?: Record<string, unknown>,
): void {
  if ((LEVEL_WEIGHT[level] ?? 20) < (LEVEL_WEIGHT[LOG_LEVEL] ?? 20)) {
    return;
  }

  const timestamp = new Date().toISOString();
  const safeMeta = sanitizeMeta(meta);
  const entry = {
    timestamp,
    level,
    scope,
    message,
    ...(safeMeta && Object.keys(safeMeta).length > 0 ? { meta: safeMeta } : {}),
  };

  const line = `[${timestamp}] [${level}] [${scope}] ${message}${
    safeMeta && Object.keys(safeMeta).length > 0 ? ` ${JSON.stringify(safeMeta)}` : ''
  }`;

  if (level === 'ERROR') {
    console.error(line);
  } else if (level === 'WARN') {
    console.warn(line);
  } else {
    console.log(line);
  }

  if (LOG_TO_FILE) {
    ensureLogDir();
    try {
      const jsonLine = `${JSON.stringify(entry)}\n`;
      fs.appendFileSync(path.join(LOG_DIR, 'app.log'), jsonLine);
      if (level === 'ERROR') {
        fs.appendFileSync(path.join(LOG_DIR, 'error.log'), jsonLine);
      }
    } catch {
      // Never crash request handling if disk logging fails
    }
  }
}

export function createLogger(scope: string) {
  return {
    debug: (message: string, meta?: Record<string, unknown>) =>
      writeLog('DEBUG', scope, message, meta),
    info: (message: string, meta?: Record<string, unknown>) =>
      writeLog('INFO', scope, message, meta),
    warn: (message: string, meta?: Record<string, unknown>) =>
      writeLog('WARN', scope, message, meta),
    error: (message: string, meta?: Record<string, unknown>) =>
      writeLog('ERROR', scope, message, meta),
  };
}
