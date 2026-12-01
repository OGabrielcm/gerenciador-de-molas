import { describe, it, expect } from "vitest";
import {
  computeReorderOrder,
  computeTrackDeletion,
  computeColumnDeletion,
  getVisibleTracks,
  computeTrackReorder,
  isDueTodayOrOverdue,
  planColumnCreation,
} from "./kanban-logic";
import type { Card, Column, Track } from "../kanban-types";

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: "card-1",
    col: "todo",
    track: "track-1",
    type: "Task",
    title: "Test card",
    prio: "Média",
    starred: false,
    tags: [],
    order: 1,
    checklist: [],
    blocked_by: [],
    created_at: "2025-01-01T00:00:00.000Z",
    updated_at: "2025-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: "track-1",
    name: "Track",
    bg: "#fff",
    border: "#000",
    fg: "#000",
    darkBg: "#111",
    darkFg: "#eee",
    order: 0,
    ...overrides,
  };
}

function makeColumn(overrides: Partial<Column> = {}): Column {
  return { id: "todo", name: "To Do", order: 1, ...overrides };
}

const NOW = "2025-06-15T12:00:00.000Z";

// ── computeReorderOrder ───────────────────────────────────────────────────────

describe("computeReorderOrder", () => {
  it("returns null when the card does not exist", () => {
    expect(computeReorderOrder([], "ghost", {})).toBeNull();
  });

  it("returns null when nothing actually changes (same col/track/order)", () => {
    // Card sozinho na coluna, sem âncora → newOrder=1, igual ao atual → null.
    const cards = [makeCard({ id: "a", order: 1 })];
    expect(computeReorderOrder(cards, "a", {})).toBeNull();
  });

  it("returns null when beforeId anchor is not in the target column", () => {
    const cards = [makeCard({ id: "a", order: 1 })];
    expect(computeReorderOrder(cards, "a", { beforeId: "nope" })).toBeNull();
  });

  it("returns null when afterId anchor is not in the target column", () => {
    const cards = [makeCard({ id: "a", order: 1 })];
    expect(computeReorderOrder(cards, "a", { afterId: "nope" })).toBeNull();
  });

  it("drops to the end of an empty target column with order 1", () => {
    const cards = [makeCard({ id: "a", col: "todo", order: 5 })];
    const res = computeReorderOrder(cards, "a", { col: "done" });
    expect(res).toEqual({ col: "done", track: "track-1", order: 1 });
  });

  it("appends to the end of a populated column (max order + 1)", () => {
    const cards = [
      makeCard({ id: "a", col: "done", order: 1 }),
      makeCard({ id: "b", col: "done", order: 2 }),
      makeCard({ id: "moving", col: "todo", order: 9 }),
    ];
    const res = computeReorderOrder(cards, "moving", { col: "done" });
    expect(res).toEqual({ col: "done", track: "track-1", order: 3 });
  });

  it("inserts between two cards using the midpoint (beforeId)", () => {
    const cards = [
      makeCard({ id: "a", col: "todo", order: 1 }),
      makeCard({ id: "b", col: "todo", order: 2 }),
      makeCard({ id: "moving", col: "backlog", order: 9 }),
    ];
    // Inserir ANTES de "b": meio entre a(1) e b(2) = 1.5
    const res = computeReorderOrder(cards, "moving", { col: "todo", beforeId: "b" });
    expect(res).toEqual({ col: "todo", track: "track-1", order: 1.5 });
  });

  it("inserts before the first card using order - 1 (no previous neighbor)", () => {
    const cards = [
      makeCard({ id: "a", col: "todo", order: 1 }),
      makeCard({ id: "moving", col: "backlog", order: 9 }),
    ];
    const res = computeReorderOrder(cards, "moving", { col: "todo", beforeId: "a" });
    expect(res).toEqual({ col: "todo", track: "track-1", order: 0 });
  });

  it("inserts between two cards using the midpoint (afterId)", () => {
    const cards = [
      makeCard({ id: "a", col: "todo", order: 1 }),
      makeCard({ id: "b", col: "todo", order: 2 }),
      makeCard({ id: "moving", col: "backlog", order: 9 }),
    ];
    // Inserir DEPOIS de "a": meio entre a(1) e b(2) = 1.5
    const res = computeReorderOrder(cards, "moving", { col: "todo", afterId: "a" });
    expect(res).toEqual({ col: "todo", track: "track-1", order: 1.5 });
  });

  it("inserts after the last card using order + 1 (no next neighbor)", () => {
    const cards = [
      makeCard({ id: "a", col: "todo", order: 1 }),
      makeCard({ id: "b", col: "todo", order: 2 }),
      makeCard({ id: "moving", col: "backlog", order: 9 }),
    ];
    const res = computeReorderOrder(cards, "moving", { col: "todo", afterId: "b" });
    expect(res).toEqual({ col: "todo", track: "track-1", order: 3 });
  });

  it("scopes the target column by track, not just column id", () => {
    const cards = [
      makeCard({ id: "a", track: "t1", col: "todo", order: 1 }),
      makeCard({ id: "b", track: "t2", col: "todo", order: 50 }),
      makeCard({ id: "moving", track: "t1", col: "backlog", order: 9 }),
    ];
    // Move para t2/todo: lá só existe "b" (order 50) → final = 51.
    const res = computeReorderOrder(cards, "moving", { track: "t2", col: "todo" });
    expect(res).toEqual({ col: "todo", track: "t2", order: 51 });
  });
});

// ── computeTrackDeletion ──────────────────────────────────────────────────────

describe("computeTrackDeletion", () => {
  it("reassigns orphan cards to the first remaining track", () => {
    const tracks = [makeTrack({ id: "t1" }), makeTrack({ id: "t2" })];
    const cards = [makeCard({ id: "a", track: "t1" }), makeCard({ id: "b", track: "t2" })];
    const res = computeTrackDeletion(cards, tracks, [], "t1", NOW);

    expect(res.remaining).toEqual([makeTrack({ id: "t2" })]);
    expect(res.fallbackId).toBe("t2");
    expect(res.movedCardIds).toEqual(["a"]);
    expect(res.deletedCardIds).toEqual([]);
    expect(res.cards.find((c) => c.id === "a")).toMatchObject({ track: "t2", updated_at: NOW });
    // Card de outra track não é tocado.
    expect(res.cards.find((c) => c.id === "b")).toMatchObject({
      track: "t2",
      updated_at: "2025-01-01T00:00:00.000Z",
    });
  });

  it("moves orphans to a column the destination area shows, at the end of it", () => {
    const tracks = [makeTrack({ id: "t1" }), makeTrack({ id: "t2", order: 1 })];
    const columns = [
      makeColumn({ id: "t1-todo", order: 0, track_id: "t1" }),
      makeColumn({ id: "t2-todo", order: 0, track_id: "t2" }),
      makeColumn({ id: "t2-done", order: 1, track_id: "t2" }),
    ];
    const cards = [
      makeCard({ id: "x", track: "t2", col: "t2-todo", order: 4 }),
      makeCard({ id: "a", track: "t1", col: "t1-todo", order: 2 }),
      makeCard({ id: "b", track: "t1", col: "t1-todo", order: 1 }),
    ];
    const res = computeTrackDeletion(cards, tracks, columns, "t1", NOW);

    // Coluna "t1-todo" não existe na área t2 → primeira coluna de t2, depois
    // do "x" (order 4), preservando a ordem relativa b(1) < a(2).
    expect(res.cards.find((c) => c.id === "b")).toMatchObject({
      track: "t2",
      col: "t2-todo",
      order: 5,
    });
    expect(res.cards.find((c) => c.id === "a")).toMatchObject({
      track: "t2",
      col: "t2-todo",
      order: 6,
    });
    expect(res.cards.find((c) => c.id === "x")).toMatchObject({ order: 4 });
  });

  it("keeps the card's column when it also exists in the destination area", () => {
    const tracks = [makeTrack({ id: "t1" }), makeTrack({ id: "t2", order: 1 })];
    // Sem colunas próprias: as duas áreas usam as globais.
    const columns = [makeColumn({ id: "todo", order: 0 }), makeColumn({ id: "done", order: 1 })];
    const cards = [makeCard({ id: "a", track: "t1", col: "done", order: 7 })];
    const res = computeTrackDeletion(cards, tracks, columns, "t1", NOW);

    expect(res.cards[0]).toMatchObject({ track: "t2", col: "done", order: 1 });
  });

  it("deletes orphan cards when no track remains", () => {
    const tracks = [makeTrack({ id: "t1" })];
    const cards = [makeCard({ id: "a", track: "t1" }), makeCard({ id: "b", track: "t1" })];
    const res = computeTrackDeletion(cards, tracks, [], "t1", NOW);

    expect(res.remaining).toEqual([]);
    expect(res.fallbackId).toBeNull();
    expect(res.movedCardIds).toEqual([]);
    expect(res.deletedCardIds).toEqual(["a", "b"]);
    expect(res.cards).toEqual([]);
  });

  it("does not mutate the input arrays", () => {
    const tracks = [makeTrack({ id: "t1" }), makeTrack({ id: "t2" })];
    const cards = [makeCard({ id: "a", track: "t1" })];
    const cardsBefore = structuredClone(cards);
    computeTrackDeletion(cards, tracks, [], "t1", NOW);
    expect(cards).toEqual(cardsBefore);
  });
});

// ── computeColumnDeletion ─────────────────────────────────────────────────────

describe("computeColumnDeletion", () => {
  it("reassigns orphan cards to the first remaining column, at its end", () => {
    const columns = [makeColumn({ id: "todo" }), makeColumn({ id: "done", order: 2 })];
    const cards = [
      makeCard({ id: "a", col: "todo", order: 1 }),
      makeCard({ id: "b", col: "done", order: 3 }),
    ];
    const res = computeColumnDeletion(cards, columns, "todo", NOW);

    expect(res.fallbackId).toBe("done");
    expect(res.movedCardIds).toEqual(["a"]);
    expect(res.deletedCardIds).toEqual([]);
    expect(res.cards.find((c) => c.id === "a")).toMatchObject({
      col: "done",
      order: 4,
      updated_at: NOW,
    });
  });

  it("resolves the destination per card area, not globally", () => {
    // Área t1 tem colunas próprias; t2 usa as globais. A primeira coluna da
    // lista global ("g-todo") não é válida para os cards de t1.
    const columns = [
      makeColumn({ id: "g-todo", order: 0 }),
      makeColumn({ id: "t1-a", order: 0, track_id: "t1" }),
      makeColumn({ id: "t1-b", order: 1, track_id: "t1" }),
    ];
    const cards = [makeCard({ id: "a", track: "t1", col: "t1-a" })];
    const res = computeColumnDeletion(cards, columns, "t1-a", NOW);

    expect(res.fallbackId).toBe("t1-b");
    expect(res.cards[0]).toMatchObject({ track: "t1", col: "t1-b" });
  });

  it("deletes orphan cards when their area has no column left", () => {
    const columns = [makeColumn({ id: "todo" })];
    const cards = [makeCard({ id: "a", col: "todo" })];
    const res = computeColumnDeletion(cards, columns, "todo", NOW);

    expect(res.fallbackId).toBeNull();
    expect(res.movedCardIds).toEqual([]);
    expect(res.deletedCardIds).toEqual(["a"]);
    expect(res.cards).toEqual([]);
  });
});

// ── getVisibleTracks ──────────────────────────────────────────────────────────

describe("getVisibleTracks", () => {
  const tracks = [
    makeTrack({ id: "work", name: "Work", order: 0 }),
    makeTrack({ id: "college", name: "College", order: 1 }),
    makeTrack({ id: "ai-dev", name: "AI / Dev", order: 2 }),
  ];

  it("shows all areas when no area is selected and there is no search", () => {
    expect(getVisibleTracks(tracks, [], [], "").map((track) => track.id)).toEqual([
      "work",
      "college",
      "ai-dev",
    ]);
  });

  it("shows only selected areas", () => {
    expect(getVisibleTracks(tracks, [], ["work", "ai-dev"], "").map((track) => track.id)).toEqual([
      "work",
      "ai-dev",
    ]);
  });

  it("keeps search optimization by hiding selected areas without matching cards", () => {
    const filteredCards = [makeCard({ id: "match", track: "ai-dev" })];

    expect(
      getVisibleTracks(tracks, filteredCards, ["work", "ai-dev"], "langgraph").map(
        (track) => track.id,
      ),
    ).toEqual(["ai-dev"]);
  });
});

describe("computeTrackReorder", () => {
  const tracks = [
    makeTrack({ id: "a", order: 0 }),
    makeTrack({ id: "b", order: 1 }),
    makeTrack({ id: "c", order: 2 }),
  ];
  const ids = (r: Track[] | null) => r?.map((t) => `${t.id}:${t.order}`);

  it("moves a track before the target and renumbers order", () => {
    expect(ids(computeTrackReorder(tracks, "c", "a", "before"))).toEqual(["c:0", "a:1", "b:2"]);
  });

  it("moves a track after the target", () => {
    expect(ids(computeTrackReorder(tracks, "a", "c", "after"))).toEqual(["b:0", "c:1", "a:2"]);
  });

  it("returns null when the position does not change", () => {
    expect(computeTrackReorder(tracks, "a", "b", "before")).toBeNull();
    expect(computeTrackReorder(tracks, "b", "a", "after")).toBeNull();
    expect(computeTrackReorder(tracks, "a", "a", "after")).toBeNull();
  });

  it("returns null for unknown ids", () => {
    expect(computeTrackReorder(tracks, "x", "a", "before")).toBeNull();
    expect(computeTrackReorder(tracks, "a", "x", "before")).toBeNull();
  });

  it("normalizes unsorted input and gaps in order", () => {
    const messy = [
      makeTrack({ id: "c", order: 9 }),
      makeTrack({ id: "a", order: 1 }),
      makeTrack({ id: "b", order: 5 }),
    ];
    expect(ids(computeTrackReorder(messy, "a", "b", "after"))).toEqual(["b:0", "a:1", "c:2"]);
  });
});

describe("isDueTodayOrOverdue", () => {
  const today = "2026-11-23";

  it("inclui card com prazo hoje, mesmo concluído", () => {
    expect(isDueTodayOrOverdue(makeCard({ date: today }), today, [])).toBe(true);
    expect(isDueTodayOrOverdue(makeCard({ date: today, col: "done" }), today, [])).toBe(true);
  });

  it("inclui vencido não concluído e exclui vencido concluído", () => {
    expect(isDueTodayOrOverdue(makeCard({ date: "2026-11-20", col: "todo" }), today, [])).toBe(
      true,
    );
    expect(isDueTodayOrOverdue(makeCard({ date: "2026-11-20", col: "done" }), today, [])).toBe(
      false,
    );
  });

  it("exclui card sem prazo ou com prazo futuro", () => {
    expect(isDueTodayOrOverdue(makeCard({ date: undefined }), today, [])).toBe(false);
    expect(isDueTodayOrOverdue(makeCard({ date: "2026-11-24" }), today, [])).toBe(false);
  });
});

describe("planColumnCreation", () => {
  const ids = () => {
    let n = 0;
    return () => `new-${++n}`;
  };
  const globals: Column[] = [
    { id: "backlog", name: "Backlog", order: 0 },
    { id: "doing", name: "Doing", order: 1 },
    { id: "done", name: "Done", order: 2, wip_limit: 4 },
  ];

  it("insere a coluna nova antes da última (a de concluído)", () => {
    const plan = planColumnCreation(globals, " Bloqueado ", undefined, ids());
    expect(plan.created).toMatchObject({ name: "Bloqueado", order: 2, track_id: undefined });
    expect([...plan.reordered.values()]).toEqual([{ ...globals[2], order: 3 }]);
    expect(plan.clones).toEqual([]);
    expect(plan.remap.size).toBe(0);
  });

  it("clona as globais na primeira coluna própria de uma área", () => {
    const plan = planColumnCreation(globals, "Revisão", "t1", ids());
    expect(plan.clones.map((c) => [c.name, c.order, c.track_id])).toEqual([
      ["Backlog", 0, "t1"],
      ["Doing", 1, "t1"],
      ["Done", 3, "t1"],
    ]);
    expect(plan.clones[2].wip_limit).toBe(4);
    expect(plan.created).toMatchObject({ name: "Revisão", order: 2, track_id: "t1" });
    // Cards da área deixam as globais e passam a apontar para os clones.
    expect(plan.remap.get("backlog")).toBe(plan.clones[0].id);
    expect(plan.remap.get("done")).toBe(plan.clones[2].id);
    // As globais não são alteradas.
    expect(plan.reordered.size).toBe(0);
    // A última coluna da área continua sendo o clone de "Done".
    const area = [...plan.clones, plan.created].sort((a, b) => a.order - b.order);
    expect(area[area.length - 1].name).toBe("Done");
  });

  it("área que já tem colunas próprias não clona nada", () => {
    const own: Column[] = [
      { id: "a", name: "A", order: 0, track_id: "t1" },
      { id: "b", name: "B", order: 1, track_id: "t1" },
    ];
    const plan = planColumnCreation([...globals, ...own], "C", "t1", ids());
    expect(plan.clones).toEqual([]);
    expect(plan.created.order).toBe(1);
    expect(plan.reordered.get("b")?.order).toBe(2);
  });

  it("com menos de duas colunas, acrescenta no fim", () => {
    const one: Column[] = [{ id: "a", name: "A", order: 3 }];
    expect(planColumnCreation(one, "B", undefined, ids()).created.order).toBe(4);
    expect(planColumnCreation([], "A", undefined, ids()).created.order).toBe(5);
  });
});
