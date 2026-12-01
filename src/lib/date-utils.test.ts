import { describe, it, expect } from "vitest";
import { addMonths, toLocalIso } from "./date-utils";

describe("addMonths", () => {
  it("31/01 + 1 mês cai em fevereiro (não transborda para março)", () => {
    expect(toLocalIso(addMonths(new Date(2026, 0, 31), 1))).toBe("2026-02-28");
  });

  it("31/03 - 1 mês cai em fevereiro (não fica em março)", () => {
    expect(toLocalIso(addMonths(new Date(2026, 2, 31), -1))).toBe("2026-02-28");
  });

  it("31/05 + 1 mês cai em junho", () => {
    expect(toLocalIso(addMonths(new Date(2026, 4, 31), 1))).toBe("2026-06-30");
  });

  it("mantém o dia quando ele existe no mês de destino e vira o ano", () => {
    expect(toLocalIso(addMonths(new Date(2026, 11, 15), 1))).toBe("2027-01-15");
    expect(toLocalIso(addMonths(new Date(2026, 0, 15), -1))).toBe("2025-12-15");
  });
});
