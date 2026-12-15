// Simulated heavy vendored lookup table exclusively retained by telemetry.ts.
export interface SchemaEntry {
  readonly code: string;
  readonly category: string;
  readonly description: string;
}

export const TELEMETRY_SCHEMA_TABLE: readonly SchemaEntry[] = [
  { code: "EVT_001", category: "http", description: "Inbound request lifecycle start marker with route metadata" },
  { code: "EVT_002", category: "http", description: "Inbound request header parsing and content negotiation phase" },
  { code: "EVT_003", category: "http", description: "Outbound response serialization and status code emission" },
  { code: "EVT_004", category: "http", description: "Upstream gateway timeout or premature socket termination" },
  { code: "EVT_005", category: "http", description: "Keep-alive connection pool reuse and socket dispatch" },
  { code: "EVT_006", category: "auth", description: "Bearer token signature verification against cached JWKS" },
  { code: "EVT_007", category: "auth", description: "Session cookie refresh and sliding expiration update" },
  { code: "EVT_008", category: "auth", description: "Role-based access policy evaluation for protected route" },
  { code: "EVT_009", category: "auth", description: "Rate-limit token bucket check and burst allowance" },
  { code: "EVT_010", category: "auth", description: "Anonymous guest fallback context initialization" },
  { code: "EVT_011", category: "cache", description: "In-memory LRU lookup hit with remaining TTL check" },
  { code: "EVT_012", category: "cache", description: "In-memory LRU lookup miss triggering origin fetch" },
  { code: "EVT_013", category: "cache", description: "Background stale-while-revalidate refresh scheduled" },
  { code: "EVT_014", category: "cache", description: "Cache eviction due to memory watermark threshold" },
  { code: "EVT_015", category: "cache", description: "Manual namespace invalidation broadcast acknowledged" },
  { code: "EVT_016", category: "db", description: "Connection pool checkout waiting time measurement" },
  { code: "EVT_017", category: "db", description: "Prepared statement parameter binding and execution" },
  { code: "EVT_018", category: "db", description: "Read-replica routing decision based on lag budget" },
  { code: "EVT_019", category: "db", description: "Transaction commit latency and write-ahead log flush" },
  { code: "EVT_020", category: "db", description: "Serialization conflict retry scheduled with backoff" },
  { code: "EVT_021", category: "queue", description: "Background job enqueued into priority partition" },
  { code: "EVT_022", category: "queue", description: "Worker lease acquired with visibility timeout window" },
  { code: "EVT_023", category: "queue", description: "Worker heartbeat extended for long-running batch" },
  { code: "EVT_024", category: "queue", description: "Job moved to dead-letter queue after max attempts" },
  { code: "EVT_025", category: "queue", description: "Batch consumer drain completed before graceful shutdown" },
  { code: "EVT_026", category: "ui", description: "Initial client hydration boundary reconciliation timing" },
  { code: "EVT_027", category: "ui", description: "Route transition prefetch completion and cache warm" },
  { code: "EVT_028", category: "ui", description: "Virtual list viewport window recalculation pass" },
  { code: "EVT_029", category: "ui", description: "Form validation error summary focus management" },
  { code: "EVT_030", category: "ui", description: "Accessibility live-region announcement dispatched" },
  { code: "EVT_031", category: "media", description: "Responsive image variant selection for device pixel ratio" },
  { code: "EVT_032", category: "media", description: "Progressive decode completion for hero container asset" },
  { code: "EVT_033", category: "media", description: "Audio buffer underrun recovery and resynchronization" },
  { code: "EVT_034", category: "media", description: "Chunked upload part checksum verification passed" },
  { code: "EVT_035", category: "media", description: "Thumbnail pipeline transcode artifact persisted" },
  { code: "EVT_036", category: "billing", description: "Usage metering record aggregated into hourly bucket" },
  { code: "EVT_037", category: "billing", description: "Invoice line-item tax calculation completed cleanly" },
  { code: "EVT_038", category: "billing", description: "Webhook idempotency key deduplicated duplicate event" },
  { code: "EVT_039", category: "billing", description: "Subscription entitlement cache synchronized from ledger" },
  { code: "EVT_040", category: "billing", description: "Dunning retry notification queued for grace period" },
  { code: "EVT_041", category: "search", description: "Query tokenizer normalization and synonym expansion" },
  { code: "EVT_042", category: "search", description: "Inverted index posting list intersection completed" },
  { code: "EVT_043", category: "search", description: "Facet count aggregation over filtered candidate set" },
  { code: "EVT_044", category: "search", description: "Snippet highlighter window extraction finished" },
  { code: "EVT_045", category: "search", description: "Zero-result fallback suggestion query executed" },
  { code: "EVT_046", category: "system", description: "Event loop lag sample exceeded diagnostic threshold" },
  { code: "EVT_047", category: "system", description: "Heap snapshot allocation watermark telemetry sample" },
  { code: "EVT_048", category: "system", description: "Process signal received initiating graceful drain" },
  { code: "EVT_049", category: "system", description: "Configuration reload applied without dropping sockets" },
  { code: "EVT_050", category: "system", description: "Healthcheck readiness probe transitioned to healthy" }
];

export function lookupCode(event: string): string {
  const match = TELEMETRY_SCHEMA_TABLE.find((entry) => entry.category === event);
  return match ? match.code : "EVT_000";
}
