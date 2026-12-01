import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createClient } from "@supabase/supabase-js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { z } from "zod";
import {
  createTask,
  createTaskSchema,
  createTaskShape,
  dateSchema,
  doneColumnForTrack,
  formatZodError,
  groupColumnsByTrack,
  loadBoard,
  nextOrderFor,
  prioSchema,
  resolvePlacement,
  sanitizeLimit,
  typeSchema,
} from "./_lib/board.js";

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const TTL_API_KEY = process.env.TTL_API_KEY!;
const TTL_USER_ID = process.env.TTL_USER_ID!;

const UNAUTHORIZED = {
  content: [
    {
      type: "text" as const,
      text: "Não autorizado. Envie Authorization: Bearer <TTL_API_KEY> (ou ?key=<TTL_API_KEY> na URL do conector).",
    },
  ],
};

const fail = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });
const ok = (text: string) => ({ content: [{ type: "text" as const, text }] });

function createMcpServer(authorized: boolean) {
  const server = new McpServer({
    name: "molas-kanban",
    version: "1.0.0",
  });

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  server.tool(
    "list_tasks",
    "Lista as tasks do board Molas Kanban com filtros opcionais",
    {
      col: z
        .string()
        .optional()
        .describe("ID da coluna (ex: backlog, todo, inprogress, review, done)"),
      track: z.string().optional().describe("ID (UUID) da área/track — veja list_tracks"),
      prio: prioSchema.optional().describe("Prioridade do card"),
      type: typeSchema.optional().describe("Tipo do card"),
      starred: z.boolean().optional().describe("Apenas cards favoritados"),
      limit: z.number().optional().default(50).describe("Máximo de tasks a retornar"),
    },
    async ({ col, track, prio, type, starred, limit }) => {
      if (!authorized) return UNAUTHORIZED;
      let query = supabase
        .from("tasks")
        .select(
          "id, title, col, track, type, prio, desc, date, starred, tags, checklist, blocked_by, order, created_at, updated_at",
        )
        .eq("user_id", TTL_USER_ID)
        .order("order", { ascending: true })
        .limit(sanitizeLimit(limit));

      if (col) query = query.eq("col", col);
      if (track) query = query.eq("track", track);
      if (prio) query = query.eq("prio", prio);
      if (type) query = query.eq("type", type);
      if (starred !== undefined) query = query.eq("starred", starred);

      const { data, error } = await query;
      if (error) return { content: [{ type: "text", text: `Erro: ${error.message}` }] };

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ tasks: data, count: data?.length ?? 0 }, null, 2),
          },
        ],
      };
    },
  );

  server.tool(
    "create_task",
    "Cria uma nova task no board Molas Kanban. `track` é obrigatório (use list_tracks para obter o ID da área e as colunas válidas dela).",
    createTaskShape,
    async (args) => {
      if (!authorized) return UNAUTHORIZED;
      const parsed = createTaskSchema.safeParse(args);
      if (!parsed.success) return fail(`Erro ao criar task: ${formatZodError(parsed.error)}`);

      const result = await createTask(supabase, TTL_USER_ID, parsed.data);
      if (!result.ok) return fail(`Erro ao criar task: ${result.error}`);
      return ok(`Task criada com sucesso!\n${JSON.stringify(result.task, null, 2)}`);
    },
  );

  server.tool(
    "update_task",
    "Atualiza campos de uma task existente (só os campos enviados mudam). Para mover de coluna/área use col/track.",
    {
      id: z.string().min(1).describe("ID da task (obrigatório)"),
      title: z.string().trim().min(1).optional().describe("Novo título"),
      desc: z.string().nullable().optional().describe("Nova descrição (null limpa)"),
      prio: prioSchema.optional().describe("Nova prioridade"),
      date: dateSchema.nullable().optional().describe("Prazo YYYY-MM-DD (null limpa o prazo)"),
      col: z.string().min(1).optional().describe("ID da coluna destino (válida para a área)"),
      track: z.string().min(1).optional().describe("ID (UUID) da área destino"),
      starred: z.boolean().optional().describe("Favoritar/desfavoritar"),
    },
    async ({ id, title, desc, prio, date, col, track, starred }) => {
      if (!authorized) return UNAUTHORIZED;

      const patch: Record<string, unknown> = {};
      if (title !== undefined) patch.title = title;
      if (desc !== undefined) patch.desc = desc;
      if (prio !== undefined) patch.prio = prio;
      if (date !== undefined) patch.date = date;
      if (starred !== undefined) patch.starred = starred;
      if (Object.keys(patch).length === 0 && col === undefined && track === undefined) {
        return fail("Nenhum campo para atualizar: envie ao menos um campo além do id.");
      }

      const { data: current, error: findError } = await supabase
        .from("tasks")
        .select("id, col, track")
        .eq("user_id", TTL_USER_ID)
        .eq("id", id)
        .maybeSingle();
      if (findError) return fail(`Erro ao buscar task "${id}": ${findError.message}`);
      if (!current) return fail(`Task "${id}" não encontrada.`);

      if (col !== undefined || track !== undefined) {
        const board = await loadBoard(supabase, TTL_USER_ID);
        if (board.error) return fail(`Erro: ${board.error}`);
        const targetTrack = track ?? (current.track as string);
        let place = resolvePlacement(board.tracks, board.columns, targetTrack, col ?? current.col);
        // Mudou só a área e a coluna atual não existe nela: cai na primeira da área nova.
        if (!place.ok && col === undefined) {
          place = resolvePlacement(board.tracks, board.columns, targetTrack);
        }
        if (!place.ok) return fail(`Erro ao atualizar task: ${place.error}`);
        if (place.col !== current.col || place.track !== current.track) {
          patch.col = place.col;
          patch.track = place.track;
          // Card que muda de coluna/área vai pro final da nova coluna (igual ao front).
          patch.order = await nextOrderFor(supabase, TTL_USER_ID, place.track, place.col, id);
        }
      }

      patch.updated_at = new Date().toISOString();
      const { data, error } = await supabase
        .from("tasks")
        .update(patch)
        .eq("user_id", TTL_USER_ID)
        .eq("id", id)
        .select()
        .maybeSingle();
      if (error) return fail(`Erro ao atualizar task: ${error.message}`);
      if (!data) return fail(`Task "${id}" não encontrada.`);
      return ok(`Task atualizada!\n${JSON.stringify(data, null, 2)}`);
    },
  );

  server.tool(
    "complete_task",
    "Conclui uma task: move o card para a coluna final (última) da área dele.",
    { id: z.string().min(1).describe("ID da task (obrigatório)") },
    async ({ id }) => {
      if (!authorized) return UNAUTHORIZED;

      const { data: current, error: findError } = await supabase
        .from("tasks")
        .select("*")
        .eq("user_id", TTL_USER_ID)
        .eq("id", id)
        .maybeSingle();
      if (findError) return fail(`Erro ao buscar task "${id}": ${findError.message}`);
      if (!current) return fail(`Task "${id}" não encontrada.`);

      const board = await loadBoard(supabase, TTL_USER_ID);
      if (board.error) return fail(`Erro: ${board.error}`);
      const done = doneColumnForTrack(board.columns, current.track as string);
      if (!done) {
        return fail(
          "A área desta task não tem coluna final (precisa de ao menos 2 colunas) — não há como concluir.",
        );
      }
      if (current.col === done.id) {
        return ok(`Task já estava concluída (${done.name}).\n${JSON.stringify(current, null, 2)}`);
      }

      const { data, error } = await supabase
        .from("tasks")
        .update({
          col: done.id,
          order: await nextOrderFor(supabase, TTL_USER_ID, current.track as string, done.id, id),
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", TTL_USER_ID)
        .eq("id", id)
        .select()
        .maybeSingle();
      if (error) return fail(`Erro ao concluir task: ${error.message}`);
      if (!data) return fail(`Task "${id}" não encontrada.`);
      return ok(`Task concluída (${done.name})!\n${JSON.stringify(data, null, 2)}`);
    },
  );

  server.tool(
    "list_tracks",
    "Lista as áreas (tracks) do board, cada uma já com suas colunas válidas, a coluna padrão e a coluna de concluído",
    {},
    async () => {
      if (!authorized) return UNAUTHORIZED;
      const board = await loadBoard(supabase, TTL_USER_ID);
      if (board.error) return fail(`Erro: ${board.error}`);

      return ok(
        JSON.stringify(
          {
            // Cada área com as colunas que valem para ela (use estes IDs em col).
            tracks: groupColumnsByTrack(board.tracks, board.columns),
            // Lista crua (track_id null = coluna global/template).
            columns: board.columns,
          },
          null,
          2,
        ),
      );
    },
  );

  return server;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Mcp-Session-Id");
  res.setHeader("Access-Control-Allow-Methods", "POST, DELETE, OPTIONS");

  if (req.method === "OPTIONS") return res.status(204).end();

  // Servidor stateless: não há stream SSE para abrir via GET.
  if (req.method !== "POST" && req.method !== "DELETE") {
    res.setHeader("Allow", "POST, DELETE, OPTIONS");
    return res.status(405).json({ error: "Method not allowed" });
  }

  // "Soft auth": NUNCA retornamos 401 — isso dispararia o fluxo OAuth do
  // Claude. Em vez disso, conectamos sempre (probe/initialize passa) e
  // exigimos a key ?key=xxx dentro de cada tool para devolver dados reais.
  const header = req.headers["authorization"] ?? "";
  const headerKey = header.startsWith("Bearer ") ? header.slice(7) : "";
  // ?key= fica por compatibilidade: o conector do Claude só aceita uma URL (sem
  // header customizado). Prefira o header Authorization quando o cliente permitir.
  const queryKey = typeof req.query?.key === "string" ? req.query.key : "";
  const key = headerKey || queryKey;
  // Sem TTL_API_KEY configurada o servidor NEGA tudo (igual a api/tasks.ts):
  // uma env ausente num deploy não pode abrir o board com a service role.
  const authorized = !!TTL_API_KEY && key === TTL_API_KEY;

  const server = createMcpServer(authorized);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless
  });

  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
