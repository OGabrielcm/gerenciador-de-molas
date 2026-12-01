import { describe, expect, it } from "vitest";
import {
  type ColumnRow,
  type TrackRow,
  columnsForTrack,
  createTaskSchema,
  doneColumnForTrack,
  groupColumnsByTrack,
  resolvePlacement,
  sanitizeLimit,
} from "./board";

const tracks: TrackRow[] = [
  { id: "t-own", name: "Trabalho", order: 0 },
  { id: "t-global", name: "Estudos", order: 1 },
];

const columns: ColumnRow[] = [
  { id: "done", name: "Done", order: 4, track_id: null },
  { id: "backlog", name: "Backlog", order: 0, track_id: null },
  { id: "todo", name: "To Do", order: 1, track_id: null },
  { id: "c-b", name: "Fim", order: 1, track_id: "t-own" },
  { id: "c-a", name: "Início", order: 0, track_id: "t-own" },
];

describe("columnsForTrack", () => {
  it("usa as colunas próprias da área, ordenadas", () => {
    expect(columnsForTrack(columns, "t-own").map((c) => c.id)).toEqual(["c-a", "c-b"]);
  });
  it("cai nas globais quando a área não tem colunas próprias", () => {
    expect(columnsForTrack(columns, "t-global").map((c) => c.id)).toEqual([
      "backlog",
      "todo",
      "done",
    ]);
  });
});

describe("resolvePlacement", () => {
  it("exige track e lista as áreas válidas", () => {
    const r = resolvePlacement(tracks, columns, "");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("Trabalho (t-own)");
  });
  it("rejeita track inexistente", () => {
    const r = resolvePlacement(tracks, columns, "nope", "backlog");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("Estudos (t-global)");
  });
  it("sem col usa a primeira coluna da área", () => {
    expect(resolvePlacement(tracks, columns, "t-own")).toEqual({
      ok: true,
      track: "t-own",
      col: "c-a",
    });
    expect(resolvePlacement(tracks, columns, "t-global")).toMatchObject({ col: "backlog" });
  });
  it("rejeita coluna global em área com colunas próprias, listando as válidas", () => {
    const r = resolvePlacement(tracks, columns, "t-own", "backlog");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("Início (c-a), Fim (c-b)");
  });
  it("aceita coluna válida", () => {
    expect(resolvePlacement(tracks, columns, "t-global", "todo")).toMatchObject({ ok: true });
  });
  it("erra quando a área não tem coluna nenhuma", () => {
    expect(resolvePlacement(tracks, [], "t-own").ok).toBe(false);
  });
});

describe("doneColumnForTrack", () => {
  it("é a última coluna da área", () => {
    expect(doneColumnForTrack(columns, "t-own")?.id).toBe("c-b");
    expect(doneColumnForTrack(columns, "t-global")?.id).toBe("done");
  });
  it("área com uma coluna só não tem coluna final", () => {
    const one: ColumnRow[] = [{ id: "x", name: "X", order: 0, track_id: "t-own" }];
    expect(doneColumnForTrack(one, "t-own")).toBeNull();
    expect(doneColumnForTrack([], "t-own")).toBeNull();
  });
});

describe("groupColumnsByTrack", () => {
  it("agrupa colunas, default e done por área", () => {
    const g = groupColumnsByTrack(tracks, columns);
    expect(g[0]).toMatchObject({ id: "t-own", default_column: "c-a", done_column: "c-b" });
    expect(g[1].columns.map((c) => c.id)).toEqual(["backlog", "todo", "done"]);
  });
});

describe("createTaskSchema", () => {
  it("aplica defaults", () => {
    const r = createTaskSchema.parse({ title: "  Oi  ", track: "t-own" });
    expect(r).toMatchObject({ title: "Oi", prio: "Média", type: "Task", starred: false, tags: [] });
  });
  it("rejeita prio/type fora do enum, date inválida e track ausente", () => {
    const base = { title: "x", track: "t-own" };
    expect(createTaskSchema.safeParse({ ...base, prio: "alta" }).success).toBe(false);
    expect(createTaskSchema.safeParse({ ...base, type: "Bug" }).success).toBe(false);
    expect(createTaskSchema.safeParse({ ...base, date: "15/06/2026" }).success).toBe(false);
    expect(createTaskSchema.safeParse({ ...base, date: "2026-02-30" }).success).toBe(false);
    expect(createTaskSchema.safeParse({ ...base, date: "2026-06-15" }).success).toBe(true);
    expect(createTaskSchema.safeParse({ title: "x" }).success).toBe(false);
    expect(createTaskSchema.safeParse({ title: "   ", track: "t-own" }).success).toBe(false);
  });
});

describe("sanitizeLimit", () => {
  it("cai no default para lixo e limita o teto", () => {
    expect(sanitizeLimit("abc")).toBe(50);
    expect(sanitizeLimit(undefined)).toBe(50);
    expect(sanitizeLimit("-3")).toBe(50);
    expect(sanitizeLimit("10")).toBe(10);
    expect(sanitizeLimit(99999)).toBe(1000);
  });
});
