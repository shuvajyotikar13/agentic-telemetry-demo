export type DataSourceKind = "clickhouse" | "fixture";

export interface SeriesPoint {
  minute: string;
  p99Ms: number;
  errorRate: number;
}

export interface BreakdownItem {
  name: string;
  p99Ms: number;
  errorRate: number;
  requests: number;
  anomalous: boolean;
}

export interface ExposureCounters {
  rowsScanned: number;
  bytesToView: number;
  bytesToModel: number;
  estimatedModelTokens: number;
  rawRowsWithheld: number;
}

export interface TelemetryOverview {
  incident: {
    id: string;
    service: string;
    window: string;
    headline: string;
    baselineP99Ms: number;
    peakP99Ms: number;
    multiplier: number;
  };
  series: SeriesPoint[];
  breakdowns: {
    regions: BreakdownItem[];
    endpoints: BreakdownItem[];
    providers: BreakdownItem[];
  };
  counters: ExposureCounters;
  provenance: {
    source: DataSourceKind;
    queryId: string;
    generatedAt: string;
    tenant: string;
  };
}

export interface RawTelemetryEvent {
  eventTime: string;
  traceId: string;
  region: string;
  endpoint: string;
  provider: string;
  latencyMs: number;
  statusCode: number;
  rawMessage: string;
  piiPresent: boolean;
  injectionDetected: boolean;
}

export interface DrilldownResult {
  anomaly: {
    id: string;
    service: string;
    region: string;
    endpoint: string;
    provider: string;
    timeRange: string;
    diagnosis: string;
  };
  events: RawTelemetryEvent[];
  security: {
    rawEventsSentToModel: false;
    renderedAsEscapedText: true;
    promptInjectionDetected: boolean;
    piiRedacted: true;
  };
}

export interface BoundedSelection {
  service: string;
  region: string;
  endpoint: string;
  provider: string;
  timeRange: string;
  anomalyId: string;
}
