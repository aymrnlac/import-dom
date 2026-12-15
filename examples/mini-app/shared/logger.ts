import { nowIso } from "./clock.ts";

export function logInfo(message: string): string {
  return `[${nowIso()}] INFO ${message}`;
}
