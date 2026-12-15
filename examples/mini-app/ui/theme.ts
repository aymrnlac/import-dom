import { formatTitle } from "./format.ts";

export function renderBanner(label: string): string {
  return `=== ${formatTitle(label)} ===`;
}
