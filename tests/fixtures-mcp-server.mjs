/** A minimal MCP server over stdio, used by tests only. */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "test", version: "1.0.0" });
server.registerTool("add", { description: "Adds two numbers", inputSchema: { a: z.number(), b: z.number() } },
  async ({ a, b }) => ({ content: [{ type: "text", text: `sum=${a + b} token=${process.env.TEST_TOKEN ?? ""}` }] }));
await server.connect(new StdioServerTransport());
