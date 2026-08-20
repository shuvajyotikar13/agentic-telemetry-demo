import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import cors from "cors";
import express, { type Request, type Response } from "express";
import path from "node:path";
import { createTelemetryRepository } from "./data.js";
import { createMcpServer } from "./mcp.js";

const port = Number(process.env.PORT ?? 3001);
const sandboxPort = Number(process.env.SANDBOX_PORT ?? 3002);
const repository = await createTelemetryRepository();
const distDirectory = path.join(process.cwd(), "dist");
const publicDirectory = path.join(process.cwd(), "public");

const app = createMcpExpressApp({ host: "127.0.0.1" });
app.use(cors({ origin: true }));
app.use("/demo", express.static(distDirectory));
app.get("/", (_request, response) => {
  response.redirect("/demo/demo-host.html");
});
app.get("/health", (_request, response) => {
  response.json({ status: "ok", dataSource: repository.source });
});

app.all("/mcp", async (request: Request, response: Response) => {
  const server = createMcpServer(repository);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  response.on("close", () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(request, response, request.body);
  } catch (error) {
    console.error("MCP request failed", error);
    if (!response.headersSent) {
      response.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal MCP server error" },
        id: null,
      });
    }
  }
});

const sandboxApp = express();
sandboxApp.use((_request, response, next) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-src 'self' about: blob:; connect-src 'none'; object-src 'none'; base-uri 'none'",
  );
  next();
});
sandboxApp.use(express.static(publicDirectory));

const mainServer = app.listen(port, "127.0.0.1", () => {
  console.log(`Demo host: http://127.0.0.1:${port}`);
  console.log(`MCP endpoint: http://127.0.0.1:${port}/mcp`);
  console.log(`Data source: ${repository.source}`);
});

const sandboxServer = sandboxApp.listen(sandboxPort, "127.0.0.1", () => {
  console.log(
    `Cross-origin sandbox proxy: http://127.0.0.1:${sandboxPort}/sandbox-proxy.html`,
  );
});

async function shutdown() {
  await repository.close();
  mainServer.close();
  sandboxServer.close();
}

process.on("SIGINT", () => void shutdown().finally(() => process.exit(0)));
process.on("SIGTERM", () => void shutdown().finally(() => process.exit(0)));
