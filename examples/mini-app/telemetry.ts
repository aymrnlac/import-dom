import { logInfo } from "./shared/logger.ts";
import { encodeBatch } from "./vendor/serializer.ts";

export function emitTelemetry(event: string, value: number): string {
  logInfo(`metric ${event}=${value}`);
  return encodeBatch([{ event, value }]);
}
