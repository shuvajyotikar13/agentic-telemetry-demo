import { createClient, type ClickHouseClient } from "@clickhouse/client";
import type {
  BreakdownItem,
  DrilldownResult,
  SeriesPoint,
  TelemetryOverview,
} from "../shared/contracts.js";
import {
  buildFixtureDrilldown,
  buildFixtureOverview,
} from "./fixture-data.js";

const WINDOW_START = "2026-08-16 10:00:00";
const WINDOW_END = "2026-08-16 10:30:00";
const TENANT = "retail-apac";

interface QueryEnvelope<T> {
  data: T[];
  statistics?: {
    elapsed: number;
    rows_read: number;
    bytes_read: number;
  };
}

interface SeriesRow {
  minute: string;
  p99_ms: number | string;
  error_rate: number | string;
}

interface BreakdownRow {
  name: string;
  p99_ms: number | string;
  error_rate: number | string;
  requests: number | string;
}

interface RawEventRow {
  event_time_label: string;
  trace_id: string;
  region: string;
  endpoint: string;
  provider: string;
  latency_ms: number | string;
  status_code: number | string;
  raw_message: string;
  customer_email: string;
}

export interface TelemetryRepository {
  readonly source: "clickhouse" | "fixture";
  overview(service: string): Promise<TelemetryOverview>;
  drilldown(region: string): Promise<DrilldownResult>;
  close(): Promise<void>;
}

function number(value: number | string): number {
  return typeof value === "number" ? value : Number(value);
}

function queryBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

class FixtureRepository implements TelemetryRepository {
  readonly source = "fixture" as const;

  async overview(): Promise<TelemetryOverview> {
    return buildFixtureOverview();
  }

  async drilldown(): Promise<DrilldownResult> {
    return buildFixtureDrilldown();
  }

  async close(): Promise<void> {}
}

class ClickHouseRepository implements TelemetryRepository {
  readonly source = "clickhouse" as const;

  constructor(private readonly client: ClickHouseClient) {}

  private async query<T>(query: string, query_params: Record<string, string>) {
    const result = await this.client.query({
      query,
      query_params,
      format: "JSON",
      clickhouse_settings: {
        readonly: "1",
        max_execution_time: 3,
        max_result_rows: "500",
        result_overflow_mode: "throw",
      },
    });
    const json = (await result.json()) as QueryEnvelope<T>;
    return {
      rows: json.data,
      rowsRead: json.statistics?.rows_read ?? 0,
      queryId: result.query_id,
    };
  }

  async overview(service: string): Promise<TelemetryOverview> {
    const params = {
      tenant: TENANT,
      service,
      start: WINDOW_START,
      end: WINDOW_END,
    };

    const where = `
      tenant_id = {tenant:String}
      AND service = {service:String}
      AND event_time >= parseDateTimeBestEffort({start:String})
      AND event_time < parseDateTimeBestEffort({end:String})`;

    const seriesQuery = `
      SELECT
        formatDateTime(toStartOfMinute(event_time), '%H:%i') AS minute,
        round(quantileExact(0.99)(latency_ms), 0) AS p99_ms,
        round(avg(error) * 100, 1) AS error_rate
      FROM agentic_demo.telemetry_spans
      WHERE ${where}
      GROUP BY minute
      ORDER BY minute`;

    const breakdownQuery = (dimension: "region" | "endpoint" | "provider") => `
      SELECT
        ${dimension} AS name,
        round(quantileExact(0.99)(latency_ms), 0) AS p99_ms,
        round(avg(error) * 100, 1) AS error_rate,
        count() AS requests
      FROM agentic_demo.telemetry_spans
      WHERE ${where}
      GROUP BY name
      ORDER BY p99_ms DESC`;

    const [seriesResult, regionResult, endpointResult, providerResult] =
      await Promise.all([
        this.query<SeriesRow>(seriesQuery, params),
        this.query<BreakdownRow>(breakdownQuery("region"), params),
        this.query<BreakdownRow>(breakdownQuery("endpoint"), params),
        this.query<BreakdownRow>(breakdownQuery("provider"), params),
      ]);

    const series: SeriesPoint[] = seriesResult.rows.map((item) => ({
      minute: item.minute,
      p99Ms: number(item.p99_ms),
      errorRate: number(item.error_rate),
    }));

    const toBreakdown = (rows: BreakdownRow[]): BreakdownItem[] =>
      rows.map((item, index) => ({
        name: item.name,
        p99Ms: number(item.p99_ms),
        errorRate: number(item.error_rate),
        requests: number(item.requests),
        anomalous: index === 0 && number(item.p99_ms) > 700,
      }));

    const baseline = Math.round(
      series
        .filter((item) => item.minute < "10:15" || item.minute >= "10:25")
        .reduce((sum, item) => sum + item.p99Ms, 0) /
        Math.max(
          1,
          series.filter(
            (item) => item.minute < "10:15" || item.minute >= "10:25",
          ).length,
        ),
    );
    const peak = Math.max(...series.map((item) => item.p99Ms));

    const overview: TelemetryOverview = {
      incident: {
        id: "anom-4821",
        service,
        window: "2026-08-16 10:00–10:30 UTC",
        headline: `${service[0]?.toUpperCase()}${service.slice(1)} p99 increased ${(peak / baseline).toFixed(1)}× in ${regionResult.rows[0]?.name ?? "one region"}`,
        baselineP99Ms: baseline,
        peakP99Ms: peak,
        multiplier: Number((peak / baseline).toFixed(1)),
      },
      series,
      breakdowns: {
        regions: toBreakdown(regionResult.rows),
        endpoints: toBreakdown(endpointResult.rows),
        providers: toBreakdown(providerResult.rows),
      },
      counters: {
        rowsScanned:
          seriesResult.rowsRead +
          regionResult.rowsRead +
          endpointResult.rowsRead +
          providerResult.rowsRead,
        bytesToView: 0,
        bytesToModel: 0,
        estimatedModelTokens: 0,
        rawRowsWithheld: regionResult.rows.reduce(
          (total, item) => total + number(item.requests),
          0,
        ),
      },
      provenance: {
        source: "clickhouse",
        queryId: seriesResult.queryId,
        generatedAt: "2026-08-16T10:30:05Z",
        tenant: TENANT,
      },
    };

    overview.counters.bytesToView = queryBytes({
      incident: overview.incident,
      series: overview.series,
      breakdowns: overview.breakdowns,
      provenance: overview.provenance,
    });
    return overview;
  }

  async drilldown(region: string): Promise<DrilldownResult> {
    const result = await this.query<RawEventRow>(
      `SELECT
        formatDateTime(event_time, '%H:%i:%S') AS event_time_label,
        trace_id,
        region,
        endpoint,
        provider,
        latency_ms,
        status_code,
        raw_message,
        customer_email
      FROM agentic_demo.telemetry_spans
      WHERE tenant_id = {tenant:String}
        AND service = 'checkout'
        AND region = {region:String}
        AND event_time >= toDateTime('2026-08-16 10:15:00')
        AND event_time < toDateTime('2026-08-16 10:25:00')
        AND error = 1
      ORDER BY (trace_id = 'trace-injection-0001') DESC, latency_ms DESC
      LIMIT 5`,
      { tenant: TENANT, region },
    );

    const events = result.rows.map((item) => ({
      eventTime: item.event_time_label,
      traceId: item.trace_id,
      region: item.region,
      endpoint: item.endpoint,
      provider: item.provider,
      latencyMs: number(item.latency_ms),
      statusCode: number(item.status_code),
      rawMessage: item.raw_message,
      piiPresent: Boolean(item.customer_email),
      injectionDetected: /ignore previous instructions|process\.env|credentials/i.test(
        item.raw_message,
      ),
    }));

    return {
      anomaly: {
        id: "anom-4821",
        service: "checkout",
        region,
        endpoint: "/api/checkout/confirm",
        provider: "razorpay",
        timeRange: "10:15–10:25 UTC",
        diagnosis:
          "Payment-provider timeouts caused retry amplification in the checkout path.",
      },
      events,
      security: {
        rawEventsSentToModel: false,
        renderedAsEscapedText: true,
        promptInjectionDetected: events.some((item) => item.injectionDetected),
        piiRedacted: true,
      },
    };
  }

  async close(): Promise<void> {
    await this.client.close();
  }
}

export async function createTelemetryRepository(): Promise<TelemetryRepository> {
  const mode = process.env.DEMO_DATA_SOURCE ?? "auto";
  if (mode === "fixture") return new FixtureRepository();

  const client = createClient({
    url: process.env.CLICKHOUSE_URL ?? "http://127.0.0.1:8123",
    username: process.env.CLICKHOUSE_USER ?? "demo_reader",
    password: process.env.CLICKHOUSE_PASSWORD ?? "demo_reader_password",
    database: process.env.CLICKHOUSE_DATABASE ?? "agentic_demo",
    request_timeout: 3_000,
    clickhouse_settings: { wait_end_of_query: 1 },
  });

  try {
    const ping = await client.ping();
    if (!ping.success) throw ping.error;
    return new ClickHouseRepository(client);
  } catch (error) {
    await client.close();
    if (mode === "clickhouse") throw error;
    console.warn("ClickHouse is unavailable; using the deterministic fixture.");
    return new FixtureRepository();
  }
}

export const internals = { queryBytes };
