// Commented-out import should never be traced by the static scanner:
// import "./does-not-exist.ts";

export function formatTitle(raw: string): string {
  return raw.trim().toUpperCase();
}
