import { describe, it, expect } from "vitest";
import { getDueRoutineDate, getResumeLastGenerated } from "./routine-types";

// 2026-11-23 é segunda-feira (1). 2026-11-20 é sexta (5).
const MONDAY = "2026-11-23";

describe("getDueRoutineDate", () => {
  it("gera hoje quando hoje é dia marcado e nunca gerou", () => {
    expect(getDueRoutineDate([1], null, "2026-11-01", MONDAY)).toBe(MONDAY);
  });

  it("gera hoje quando a rotina foi criada hoje", () => {
    expect(getDueRoutineDate([1], null, MONDAY, MONDAY)).toBe(MONDAY);
  });

  it("não gera de novo no mesmo dia", () => {
    expect(getDueRoutineDate([1], MONDAY, "2026-11-01", MONDAY)).toBeNull();
  });

  it("gera o dia perdido mais recente (sexta passada) com prazo naquele dia", () => {
    expect(getDueRoutineDate([5], "2026-11-13", "2026-11-01", MONDAY)).toBe("2026-11-20");
  });

  it("não gera dia marcado anterior à criação da rotina", () => {
    expect(getDueRoutineDate([5], null, "2026-11-22", MONDAY)).toBeNull();
  });

  it("com vários dias, escolhe o mais recente", () => {
    expect(getDueRoutineDate([1, 5], "2026-11-20", "2026-11-01", MONDAY)).toBe(MONDAY);
  });

  it("sem dias marcados, não gera", () => {
    expect(getDueRoutineDate([], null, "2026-11-01", MONDAY)).toBeNull();
  });
});

describe("getResumeLastGenerated", () => {
  // 2026-11-25 é quarta-feira.
  const WEDNESDAY = "2026-11-25";

  it("retomar na quarta uma rotina de segunda não gera card retroativo", () => {
    const last = getResumeLastGenerated("2026-11-16", WEDNESDAY);
    expect(last).toBe("2026-11-24");
    expect(getDueRoutineDate([1], last, "2026-11-01", WEDNESDAY)).toBeNull();
  });

  it("retomar no próprio dia marcado ainda gera o card de hoje", () => {
    const last = getResumeLastGenerated(null, WEDNESDAY);
    expect(getDueRoutineDate([3], last, "2026-11-01", WEDNESDAY)).toBe(WEDNESDAY);
  });

  it("não regride a data se o card de hoje já foi gerado", () => {
    expect(getResumeLastGenerated(WEDNESDAY, WEDNESDAY)).toBe(WEDNESDAY);
  });
});
