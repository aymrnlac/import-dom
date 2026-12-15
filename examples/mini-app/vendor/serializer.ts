import { TELEMETRY_SCHEMA_TABLE, lookupCode } from "./heavy-buffer.ts";

export interface TelemetryRecord {
  event: string;
  value: number;
}

export function encodeBatch(records: readonly TelemetryRecord[]): string {
  return records
    .map((item) => `${lookupCode(item.event)}:${item.value}:${TELEMETRY_SCHEMA_TABLE.length}`)
    .join("|");
}
