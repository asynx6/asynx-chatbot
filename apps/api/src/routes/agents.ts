import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { agentSchema, type Agent, type AgentRun, type AuditEntry } from "../../../../packages/shared/src/index.js";
import { audit, requireUser, uuidParam, type Context } from "../context.js";
import { notFound } from "../errors.js";

const COLUMNS = `id, name, description, instructions, provider_id AS "providerId", model, tools, updated_at AS "updatedAt"`;

export async function agentRoutes(app: FastifyInstance, ctx: Context) {
  const values = async (userId: string, body: unknown) => {
    const input = agentSchema.parse(body);
    if (input.providerId) {
      const rows = await ctx.db.query("SELECT 1 FROM providers WHERE id = $1 AND user_id = $2", [input.providerId, userId]);
      if (!rows.length) throw notFound();
    }
    return [input.name, input.description, input.instructions, input.providerId, input.model, JSON.stringify(input.tools)];
  };

  app.get("/api/agents", async (request) => ctx.db.query<Agent>(
    `SELECT ${COLUMNS} FROM agents WHERE user_id = $1 ORDER BY updated_at DESC`, [requireUser(request).id]));

  app.post("/api/agents", async (request) => {
    const user = requireUser(request);
    const [agent] = await ctx.db.query<Agent>(
      `INSERT INTO agents (id, user_id, name, description, instructions, provider_id, model, tools)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLUMNS}`,
      [randomUUID(), user.id, ...(await values(user.id, request.body))]);
    await audit(ctx, user.id, "agent.create", { agentId: agent!.id });
    return agent;
  });

  app.put("/api/agents/:id", async (request) => {
    const user = requireUser(request);
    const [agent] = await ctx.db.query<Agent>(
      `UPDATE agents SET name = $3, description = $4, instructions = $5, provider_id = $6, model = $7, tools = $8, updated_at = now()
       WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
      [uuidParam(request), user.id, ...(await values(user.id, request.body))]);
    if (!agent) throw notFound();
    await audit(ctx, user.id, "agent.update", { agentId: agent.id });
    return agent;
  });

  app.delete("/api/agents/:id", async (request) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    const rows = await ctx.db.query("DELETE FROM agents WHERE id = $1 AND user_id = $2 RETURNING id", [id, user.id]);
    if (!rows.length) throw notFound();
    await audit(ctx, user.id, "agent.delete", { agentId: id });
    return { ok: true };
  });

  /** A run is a conversation started from an agent; its status is that of the latest answer. */
  app.get("/api/agent-runs", async (request) => ctx.db.query<AgentRun>(
    `SELECT c.id, c.agent_id AS "agentId", c.title, c.updated_at AS "updatedAt",
       (SELECT status FROM messages m WHERE m.conversation_id = c.id AND m.role = 'assistant' ORDER BY seq DESC LIMIT 1) AS status
     FROM conversations c WHERE c.user_id = $1 AND c.agent_id IS NOT NULL ORDER BY c.updated_at DESC LIMIT 200`,
    [requireUser(request).id]));

  app.get("/api/activity", async (request) => ctx.db.query<AuditEntry>(
    `SELECT id::text AS id, action, detail, created_at AS "createdAt" FROM audit_logs WHERE user_id = $1 ORDER BY audit_logs.id DESC LIMIT 200`,
    [requireUser(request).id]));
}
