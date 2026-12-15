import { routeRequest } from "./router.ts";
import { emitTelemetry } from "./telemetry.ts";
import { renderBanner } from "./ui/theme.ts";

export function startApp(path: string): string {
  const routed = routeRequest(path);
  emitTelemetry("request", routed.length);
  return renderBanner(routed);
}
