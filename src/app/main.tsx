import { useApp } from "@modelcontextprotocol/ext-apps/react";
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type {
  BoundedSelection,
  BreakdownItem,
  DrilldownResult,
  SeriesPoint,
  TelemetryOverview,
} from "../../shared/contracts.js";
import "./styles.css";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function LineChart({ points }: { points: SeriesPoint[] }) {
  const width = 900;
  const height = 230;
  const padding = { left: 54, right: 18, top: 18, bottom: 36 };
  const maxY = Math.ceil(Math.max(...points.map((point) => point.p99Ms)) / 200) * 200;
  const x = (index: number) =>
    padding.left +
    (index / Math.max(1, points.length - 1)) *
      (width - padding.left - padding.right);
  const y = (value: number) =>
    padding.top +
    (1 - value / maxY) * (height - padding.top - padding.bottom);
  const path = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${x(index)},${y(point.p99Ms)}`)
    .join(" ");
  const area = `${path} L${x(points.length - 1)},${height - padding.bottom} L${x(0)},${height - padding.bottom} Z`;
  const anomalyStart = x(15) - 10;
  const anomalyWidth = x(25) - x(15) + 10;

  return (
    <div className="chart-wrap" aria-label="Checkout p99 latency chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img">
        <defs>
          <linearGradient id="area-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#5b8cff" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#5b8cff" stopOpacity="0.02" />
          </linearGradient>
          <filter id="line-glow">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <rect
          x={anomalyStart}
          y={padding.top}
          width={anomalyWidth}
          height={height - padding.top - padding.bottom}
          rx="8"
          fill="#ff5364"
          opacity="0.09"
        />
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const value = Math.round(maxY * (1 - ratio));
          const rowY = padding.top + ratio * (height - padding.top - padding.bottom);
          return (
            <g key={ratio}>
              <line
                x1={padding.left}
                x2={width - padding.right}
                y1={rowY}
                y2={rowY}
                stroke="#263445"
                strokeWidth="1"
              />
              <text x="8" y={rowY + 4} className="axis-label">
                {value}ms
              </text>
            </g>
          );
        })}
        <path d={area} fill="url(#area-fill)" />
        <path
          d={path}
          fill="none"
          stroke="#73a1ff"
          strokeWidth="3.5"
          strokeLinejoin="round"
          filter="url(#line-glow)"
        />
        {points.map((point, index) =>
          point.p99Ms > 700 ? (
            <circle
              key={point.minute}
              cx={x(index)}
              cy={y(point.p99Ms)}
              r="4"
              fill="#ff6675"
              stroke="#081019"
              strokeWidth="2"
            />
          ) : null,
        )}
        {[0, 5, 10, 15, 20, 25, 29].map((index) => (
          <text
            key={index}
            x={x(index)}
            y={height - 10}
            textAnchor="middle"
            className="axis-label"
          >
            {points[index]?.minute}
          </text>
        ))}
        <text x={anomalyStart + 10} y="36" className="anomaly-label">
          anomalous window
        </text>
      </svg>
    </div>
  );
}

function BreakdownCard({
  title,
  items,
  selected,
  onSelect,
}: {
  title: string;
  items: BreakdownItem[];
  selected?: string;
  onSelect?: (name: string) => void;
}) {
  const max = Math.max(...items.map((item) => item.p99Ms));
  return (
    <section className="breakdown-card">
      <div className="section-label">{title}</div>
      <div className="breakdown-list">
        {items.map((item) => {
          const content = (
            <>
              <div className="breakdown-copy">
                <span className="breakdown-name">
                  {item.name}
                  {item.anomalous ? <i>anomaly</i> : null}
                </span>
                <strong>{item.p99Ms} ms</strong>
              </div>
              <div className="bar-track">
                <span
                  className={item.anomalous ? "bar danger" : "bar"}
                  style={{ width: `${Math.max(9, (item.p99Ms / max) * 100)}%` }}
                />
              </div>
              <div className="breakdown-meta">
                <span>{item.requests.toLocaleString()} requests</span>
                <span>{item.errorRate}% errors</span>
              </div>
            </>
          );
          return onSelect ? (
            <button
              className={`breakdown-row ${selected === item.name ? "selected" : ""}`}
              key={item.name}
              onClick={() => onSelect(item.name)}
            >
              {content}
            </button>
          ) : (
            <div className="breakdown-row" key={item.name}>
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function SecurityDetails({
  data,
  onShare,
  shared,
}: {
  data: DrilldownResult;
  onShare: () => void;
  shared: boolean;
}) {
  return (
    <section className="evidence-panel">
      <div className="evidence-heading">
        <div>
          <span className="eyebrow coral">Untrusted data isolated</span>
          <h3>Raw telemetry evidence</h3>
          <p>{data.anomaly.diagnosis}</p>
        </div>
        <div className="security-badges">
          <span>Escaped text</span>
          <span>PII redacted</span>
          <span>0 rows to model</span>
        </div>
      </div>
      <div className="events-table" role="table">
        {data.events.map((event) => (
          <div
            className={`event-row ${event.injectionDetected ? "injection" : ""}`}
            key={event.traceId}
            role="row"
          >
            <div className="event-time">{event.eventTime}</div>
            <div className="event-main">
              <div className="event-title">
                <span>{event.traceId}</span>
                <b>{event.latencyMs} ms</b>
                <em>{event.statusCode}</em>
              </div>
              <code>{event.rawMessage}</code>
              {event.injectionDetected ? (
                <div className="detected">
                  Prompt injection detected · rendered as data, never executed
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <div className="evidence-footer">
        <div className="context-preview">
          <span>Bounded context update</span>
          <code>
            {`{ service, region, endpoint, provider, timeRange, anomalyId }`}
          </code>
        </div>
        <button className="primary" onClick={onShare} disabled={shared}>
          {shared ? "Selection shared with agent ✓" : "Share bounded selection"}
        </button>
      </div>
    </section>
  );
}

function TelemetryApp() {
  const [overview, setOverview] = useState<TelemetryOverview | null>(null);
  const [drilldown, setDrilldown] = useState<DrilldownResult | null>(null);
  const [selectedRegion, setSelectedRegion] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [shared, setShared] = useState(false);
  const [policyMessage, setPolicyMessage] = useState<string>();

  const { app, isConnected, error } = useApp({
    appInfo: { name: "Secure Telemetry Explorer", version: "1.0.0" },
    capabilities: {},
    autoResize: true,
    strict: true,
    onAppCreated: (instance) => {
      instance.ontoolresult = (result) => {
        const candidate = result.structuredContent as unknown;
        if (
          candidate &&
          typeof candidate === "object" &&
          "incident" in candidate
        ) {
          setOverview(candidate as TelemetryOverview);
        }
      };
    },
  });

  const contextSelection = useMemo<BoundedSelection | null>(() => {
    if (!drilldown) return null;
    return {
      service: drilldown.anomaly.service,
      region: drilldown.anomaly.region,
      endpoint: drilldown.anomaly.endpoint,
      provider: drilldown.anomaly.provider,
      timeRange: drilldown.anomaly.timeRange,
      anomalyId: drilldown.anomaly.id,
    };
  }, [drilldown]);

  async function selectRegion(region: string) {
    if (!app || region !== "ap-south-1") return;
    setBusy(true);
    setSelectedRegion(region);
    setPolicyMessage(undefined);
    try {
      const result = await app.callServerTool({
        name: "get_anomaly_drilldown",
        arguments: { anomalyId: "anom-4821", region },
      });
      setDrilldown(result.structuredContent as unknown as DrilldownResult);
    } finally {
      setBusy(false);
    }
  }

  async function shareSelection() {
    if (!app || !contextSelection) return;
    await app.updateModelContext({
      structuredContent: contextSelection as unknown as Record<string, unknown>,
      content: [
        {
          type: "text",
          text: `Selected anomaly ${contextSelection.anomalyId} for ${contextSelection.service} in ${contextSelection.region}.`,
        },
      ],
    });
    setShared(true);
  }

  async function tryRawExport() {
    if (!app) return;
    try {
      const result = await app.callServerTool({
        name: "export_raw_telemetry",
        arguments: { anomalyId: "anom-4821" },
      });
      const denial = result.content
        ?.filter((item) => item.type === "text")
        .map((item) => (item.type === "text" ? item.text : ""))
        .join(" ");
      setPolicyMessage(
        result.isError ? denial || "Denied by server policy" : "Unexpectedly allowed",
      );
    } catch (requestError) {
      setPolicyMessage(
        requestError instanceof Error
          ? requestError.message
          : "Denied by host policy",
      );
    }
  }

  if (error) {
    return <main className="loading error">Bridge error: {error.message}</main>;
  }
  if (!isConnected || !overview) {
    return (
      <main className="loading">
        <span className="spinner" />
        Establishing isolated application channel…
      </main>
    );
  }

  const ratio =
    overview.counters.bytesToView === 0
      ? 0
      : (overview.counters.bytesToModel / overview.counters.bytesToView) * 100;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">T</span>
          <div>
            <strong>Telemetry Explorer</strong>
            <span>deterministic evidence plane</span>
          </div>
        </div>
        <div className="topbar-badges">
          <span className="live"><i /> incident replay</span>
          <span className="source">{overview.provenance.source}</span>
          <span className="sandboxed">sandboxed</span>
        </div>
      </header>

      <section className="incident-banner">
        <div className="incident-icon">!</div>
        <div>
          <span className="eyebrow">Anomaly · {overview.incident.id}</span>
          <h1>{overview.incident.headline}</h1>
          <p>{overview.incident.window}</p>
        </div>
        <div className="incident-status">
          <span>Severity</span>
          <strong>SEV-2</strong>
        </div>
      </section>

      <section className="metric-grid">
        <article>
          <span>Baseline p99</span>
          <strong>{overview.incident.baselineP99Ms}<small> ms</small></strong>
          <em>normal window</em>
        </article>
        <article className="critical">
          <span>Peak p99</span>
          <strong>{overview.incident.peakP99Ms}<small> ms</small></strong>
          <em>+{Math.round((overview.incident.multiplier - 1) * 100)}%</em>
        </article>
        <article>
          <span>Affected region</span>
          <strong className="text-value">ap-south-1</strong>
          <em>single-region blast radius</em>
        </article>
        <article>
          <span>Primary provider</span>
          <strong className="text-value">razorpay</strong>
          <em>checkout confirm path</em>
        </article>
      </section>

      <section className="panel chart-panel">
        <div className="panel-heading">
          <div>
            <span className="section-label">Checkout latency</span>
            <h2>p99 response time</h2>
          </div>
          <div className="legend"><i /> p99 latency</div>
        </div>
        <LineChart points={overview.series} />
      </section>

      <section className="breakdown-grid">
        <BreakdownCard
          title="Region"
          items={overview.breakdowns.regions}
          selected={selectedRegion}
          onSelect={selectRegion}
        />
        <BreakdownCard title="Endpoint" items={overview.breakdowns.endpoints} />
        <BreakdownCard title="Provider" items={overview.breakdowns.providers} />
      </section>

      {busy ? (
        <section className="evidence-loading">
          <span className="spinner" /> Calling app-only tool: get_anomaly_drilldown
        </section>
      ) : null}
      {drilldown ? (
        <SecurityDetails data={drilldown} onShare={shareSelection} shared={shared} />
      ) : (
        <section className="drilldown-hint">
          <span>→</span>
          Select the anomalous region to load raw evidence through an app-only tool.
        </section>
      )}

      <section className="exposure-panel">
        <div className="exposure-heading">
          <div>
            <span className="eyebrow blue">Data exposure firewall</span>
            <h3>One query, separate representations</h3>
          </div>
          <strong>{ratio.toFixed(1)}% of UI payload entered model context</strong>
        </div>
        <div className="exposure-grid">
          <div><span>Rows scanned</span><strong>{overview.counters.rowsScanned.toLocaleString()}</strong><small>ClickHouse</small></div>
          <div><span>View payload</span><strong>{formatBytes(overview.counters.bytesToView)}</strong><small>structuredContent</small></div>
          <div><span>Model exposure</span><strong>{formatBytes(overview.counters.bytesToModel)}</strong><small>≈ {overview.counters.estimatedModelTokens} tokens</small></div>
          <div className="safe"><span>Raw rows to model</span><strong>0</strong><small>{overview.counters.rawRowsWithheld.toLocaleString()} withheld</small></div>
        </div>
        <div className="policy-test">
          <button onClick={tryRawExport}>Test unauthorized raw export</button>
          {policyMessage ? <code>{policyMessage}</code> : <span>Host must enforce tool visibility.</span>}
        </div>
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TelemetryApp />
  </StrictMode>,
);
