import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import { createTask, createTaskSchema, formatZodError, sanitizeLimit } from "./_lib/board.js";

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const TTL_API_KEY = process.env.TTL_API_KEY!;
const TTL_USER_ID = process.env.TTL_USER_ID!;

function auth(req: VercelRequest, res: VercelResponse): boolean {
  const header = req.headers["authorization"] ?? "";
  const key = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!TTL_API_KEY || key !== TTL_API_KEY) {
    res.status(401).json({ error: "Unauthorized" });
    return false;
  }
  return true;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();

  if (!auth(req, res)) return;

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  if (req.method === "GET") {
    const { col, track, prio, type, starred, limit } = req.query as Record<string, string>;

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
    if (starred === "true") query = query.eq("starred", true);
    else if (starred === "false") query = query.eq("starred", false);

    const { data, error } = await query;
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ tasks: data, count: data?.length ?? 0 });
  }

  if (req.method === "POST") {
    // req.body é um getter que lança se o JSON vier malformado.
    let rawBody: unknown;
    try {
      rawBody = req.body;
    } catch {
      return res.status(400).json({ error: "Body inválido: envie um JSON válido." });
    }
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return res
        .status(400)
        .json({ error: "Body obrigatório: envie um objeto JSON com title e track." });
    }

    const parsed = createTaskSchema.safeParse(rawBody);
    if (!parsed.success) {
      return res.status(400).json({ error: formatZodError(parsed.error) });
    }

    const result = await createTask(supabase, TTL_USER_ID, parsed.data);
    if (!result.ok) return res.status(result.status).json({ error: result.error });
    return res.status(201).json({ task: result.task });
  }

  return res.status(405).json({ error: "Method not allowed" });
}
