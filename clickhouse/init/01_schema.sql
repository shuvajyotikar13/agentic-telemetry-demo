CREATE DATABASE IF NOT EXISTS agentic_demo;

CREATE TABLE IF NOT EXISTS agentic_demo.telemetry_spans
(
    event_time DateTime,
    trace_id String,
    service LowCardinality(String),
    region LowCardinality(String),
    endpoint LowCardinality(String),
    provider LowCardinality(String),
    latency_ms UInt32,
    status_code UInt16,
    error UInt8,
    raw_message String,
    customer_email String,
    tenant_id LowCardinality(String)
)
ENGINE = MergeTree
PARTITION BY toDate(event_time)
ORDER BY (tenant_id, service, event_time, region);
