import { after } from 'next/server';
import { SeverityNumber, type AnyValueMap, type Logger } from '@opentelemetry/api-logs';
import { BatchLogRecordProcessor, LoggerProvider } from '@opentelemetry/sdk-logs';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';

// Dedicated PostHog logger. Only lines emitted through logToPostHog() are exported;
// the app's existing console logging is untouched.
let loggerProvider: LoggerProvider | null = null;
let logger: Logger | null = null;
let hasWarnedMissingConfig = false;

function getLogger(): Logger | null {
  if (logger) {
    return logger;
  }

  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();
  if (!token || !host) {
    if (!hasWarnedMissingConfig && process.env.NODE_ENV !== 'production') {
      hasWarnedMissingConfig = true;
      const missing = !token ? 'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN' : 'NEXT_PUBLIC_POSTHOG_HOST';
      console.warn(
        `${missing} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missing} is configured`
      );
    }
    return null;
  }

  // Build the provider directly and take the logger from it, not from the global logs API.
  loggerProvider = new LoggerProvider({
    resource: resourceFromAttributes({ 'service.name': 'team-website' }),
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${host.replace(/\/+$/, '')}/i/v1/logs`,
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }),
      }),
    ],
  });
  logger = loggerProvider.getLogger('team-website-posthog');
  return logger;
}

type LogLevel = 'info' | 'warn' | 'error';

const SEVERITY: Record<LogLevel, SeverityNumber> = {
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

/**
 * Emit a structured log line to PostHog Logs. Never throws and never waits on delivery:
 * the flush is scheduled after the response is sent.
 */
export function logToPostHog(level: LogLevel, body: string, attributes: AnyValueMap = {}) {
  try {
    const activeLogger = getLogger();
    if (!activeLogger) {
      return;
    }
    activeLogger.emit({
      body,
      severityNumber: SEVERITY[level],
      severityText: level.toUpperCase(),
      attributes,
    });
    const provider = loggerProvider;
    if (provider) {
      after(async () => {
        await provider.forceFlush().catch(() => {});
      });
    }
  } catch {
    // Log export must never break the app
  }
}
