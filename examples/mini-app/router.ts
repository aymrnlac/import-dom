import { logInfo } from "./shared/logger.ts";
import { formatTitle } from "./ui/format.ts";

export function routeRequest(path: string): string {
  logInfo(`route ${path}`);
  return formatTitle(path.replace(/^\/+/, "") || "home");
}
