// Regras compartilhadas entre o REST (api/tasks.ts) e o MCP (api/mcp.ts).
// Fica em `_lib/` para a Vercel não transformar este arquivo em rota.
// As regras de coluna espelham src/lib/kanban-types.ts (columnsForTrack /
// isDoneCard): se mudarem lá, mudam aqui.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

export const PRIORITIES = ["Alta", "Média", "Baixa"] as const;
export const TASK_TYPES = ["Task", "Goal"] as const;

export const prioSchema = z.enum(PRIORITIES);
export const typeSchema = z.enum(TASK_TYPES);

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "date deve estar no formato YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "date não é uma data válida");

// Shape cru (não z.object) porque o McpServer.tool recebe o shape direto.
export const createTaskShape = {
  title: z.string().trim().min(1, "title é obrigatório").describe("Título da task (obrigatório)"),
  track: z
    .string()
    .min(1, "track é obrigatório")
    .describe("ID (UUID) da área/track — obrigatório. Liste as áreas antes de criar."),
  col: z
    .string()
    .min(1)
    .optional()
    .describe("ID da coluna destino. Se omitido, usa a primeira coluna da área."),
  prio: prioSchema.optional().default("Média").describe("Prioridade"),
  type: typeSchema.optional().default("Task").describe("Tipo"),
  desc: z.string().nullish().describe("Descrição da task"),
  date: dateSchema.nullish().describe("Prazo no formato YYYY-MM-DD"),
  starred: z.boolean().optional().default(false).describe("Favoritar o card"),
  tags: z.array(z.string()).optional().default([]).describe("Etiquetas"),
};

export const createTaskSchema = z.object(createTaskShape);
export type CreateTaskInput = z.infer<typeof createTaskSchema>;

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((i) => (i.path.length > 0 ? `${i.path.join(".")}: ${i.message}` : i.message))
    .join("; ");
}

export interface TrackRow {
  id: string;
  name: string;
  order: number;
}

export interface ColumnRow {
  id: string;
  name: string;
  order: number;
  track_id: string | null;
}

// Colunas que uma área mostra: as próprias (track_id === área), ordenadas; se
// não tiver nenhuma, as globais (track_id null). Igual ao front.
export function columnsForTrack(columns: ColumnRow[], trackId: string): ColumnRow[] {
  const own = columns.filter((c) => c.track_id === trackId);
  const pool = own.length > 0 ? own : columns.filter((c) => !c.track_id);
  return [...pool].sort((a, b) => a.order - b.order);
}

// Coluna "concluído" = a ÚLTIMA (maior order) da área. Área com 0 ou 1 coluna
// não tem coluna final (mesma exceção do isDoneCard do front).
export function doneColumnForTrack(columns: ColumnRow[], trackId: string): ColumnRow | null {
  const cols = columnsForTrack(columns, trackId);
  return cols.length > 1 ? cols[cols.length - 1] : null;
}

const describeTracks = (tracks: TrackRow[]) =>
  tracks.length > 0 ? tracks.map((t) => `${t.name} (${t.id})`).join(", ") : "(nenhuma área existe)";

const describeColumns = (cols: ColumnRow[]) => cols.map((c) => `${c.name} (${c.id})`).join(", ");

export type Placement = { ok: true; track: string; col: string } | { ok: false; error: string };

// Valida (track, col) contra o board. Sem `col`, cai na primeira coluna da área.
export function resolvePlacement(
  tracks: TrackRow[],
  columns: ColumnRow[],
  track: string | undefined | null,
  col?: string | null,
): Placement {
  if (!track) {
    return { ok: false, error: `track é obrigatório. Áreas válidas: ${describeTracks(tracks)}` };
  }
  if (!tracks.some((t) => t.id === track)) {
    return {
      ok: false,
      error: `track "${track}" não existe. Áreas válidas: ${describeTracks(tracks)}`,
    };
  }
  const valid = columnsForTrack(columns, track);
  if (valid.length === 0) {
    return { ok: false, error: `A área "${track}" não tem nenhuma coluna configurada.` };
  }
  if (!col) return { ok: true, track, col: valid[0].id };
  if (!valid.some((c) => c.id === col)) {
    return {
      ok: false,
      error: `col "${col}" não é válida para a área "${track}". Colunas válidas: ${describeColumns(valid)}`,
    };
  }
  return { ok: true, track, col };
}

// Visão agrupada para agentes: cada área já com suas colunas válidas.
export function groupColumnsByTrack(tracks: TrackRow[], columns: ColumnRow[]) {
  return tracks.map((t) => {
    const cols = columnsForTrack(columns, t.id);
    return {
      id: t.id,
      name: t.name,
      order: t.order,
      columns: cols.map((c) => ({ id: c.id, name: c.name, order: c.order })),
      default_column: cols[0]?.id ?? null,
      done_column: doneColumnForTrack(columns, t.id)?.id ?? null,
    };
  });
}

export function sanitizeLimit(raw: unknown, fallback = 50, max = 1000): number {
  const n = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), max);
}

// ── Acesso ao banco (sempre filtrado pelo userId) ──────────────────────────

export async function loadBoard(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ tracks: TrackRow[]; columns: ColumnRow[]; error: string | null }> {
  const [t, c] = await Promise.all([
    supabase.from("tracks").select("id, name, order").eq("user_id", userId).order("order"),
    supabase
      .from("columns")
      .select("id, name, order, track_id")
      .eq("user_id", userId)
      .order("order"),
  ]);
  return {
    tracks: (t.data ?? []) as TrackRow[],
    columns: (c.data ?? []) as ColumnRow[],
    error: t.error?.message ?? c.error?.message ?? null,
  };
}

// Próximo `order` em (track, col): um a mais que o maior existente — mesma
// regra do nextOrder do front. `excludeId` ignora o próprio card ao mover.
export async function nextOrderFor(
  supabase: SupabaseClient,
  userId: string,
  track: string,
  col: string,
  excludeId?: string,
): Promise<number> {
  let query = supabase
    .from("tasks")
    .select("order")
    .eq("user_id", userId)
    .eq("track", track)
    .eq("col", col)
    .order("order", { ascending: false })
    .limit(1);
  if (excludeId) query = query.neq("id", excludeId);
  const { data } = await query;
  return ((data?.[0]?.order as number | undefined) ?? 0) + 1;
}

export type CreateResult =
  { ok: true; task: Record<string, unknown> } | { ok: false; status: 400 | 500; error: string };

export async function createTask(
  supabase: SupabaseClient,
  userId: string,
  input: CreateTaskInput,
): Promise<CreateResult> {
  const board = await loadBoard(supabase, userId);
  if (board.error) return { ok: false, status: 500, error: board.error };

  const place = resolvePlacement(board.tracks, board.columns, input.track, input.col);
  if (!place.ok) return { ok: false, status: 400, error: place.error };

  const { data, error } = await supabase
    .from("tasks")
    .insert({
      user_id: userId,
      title: input.title,
      col: place.col,
      track: place.track,
      type: input.type,
      prio: input.prio,
      desc: input.desc ?? null,
      date: input.date ?? null,
      starred: input.starred,
      tags: input.tags,
      checklist: [],
      blocked_by: [],
      order: await nextOrderFor(supabase, userId, place.track, place.col),
    })
    .select()
    .single();

  if (error) return { ok: false, status: 500, error: error.message };
  return { ok: true, task: data };
}
