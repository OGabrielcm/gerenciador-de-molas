import { formatDate } from "./kanban-types";
import type { Card, Track, Column } from "./kanban-types";

export function exportToCSV(rows: Card[], tracks: Track[], columns: Column[]) {
  const headers = ["Title", "Track", "Status", "Priority", "Deadline", "Updated"];
  const csvData = [
    headers.join(","),
    ...rows.map((c) => {
      const track = tracks.find((t) => t.id === c.track)?.name ?? "";
      const col = columns.find((x) => x.id === c.col)?.name ?? "";
      return [
        c.title,
        track,
        col,
        c.prio,
        formatDate(c.date),
        new Date(c.updated_at).toLocaleDateString("pt-BR"),
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",");
    }),
  ].join("\n");

  // BOM: sem ele o Excel abre o UTF-8 como Latin-1 e quebra os acentos.
  const blob = new Blob(["\uFEFF" + csvData], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `molas-export-${new Date().toISOString().split("T")[0]}.csv`;
  link.click();
}
