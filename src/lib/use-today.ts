import { useEffect, useMemo, useState } from "react";
import { parseLocalDate, toLocalIso } from "./date-utils";

// "Hoje" (YYYY-MM-DD local) que não congela quando a aba atravessa a
// meia-noite: recalcula ao voltar o foco/visibilidade da aba.
export function useTodayIso(): string {
  const [iso, setIso] = useState(() => toLocalIso(new Date()));
  useEffect(() => {
    const refresh = () => setIso(toLocalIso(new Date()));
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return iso;
}

// Mesmo "hoje", como Date à meia-noite local (referência estável dentro do dia).
export function useToday(): Date {
  const iso = useTodayIso();
  return useMemo(() => parseLocalDate(iso), [iso]);
}
