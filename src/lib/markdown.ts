const SAFE_URL = /^(https?:\/\/|mailto:)/i;

// Marcador de link já renderizado. Usa um caractere de controle que não
// sobrevive em texto digitado, para a ênfase não mexer dentro de URLs.
const LINK_MARK = "\u0000";

// Markdown mínimo da descrição do card: negrito, itálico, links e listas com
// "- ". A saída mantém "\n" entre linhas de texto — o container deve usar
// `whitespace-pre-line` para exibi-las como quebras.
export function renderMarkdown(text: string): string {
  if (!text) return "";

  // Aspas também são escapadas: a URL do link vai para dentro de href="…",
  // e uma aspa crua fecharia o atributo e permitiria injetar onmouseover etc.
  let html = text
    .replaceAll(LINK_MARK, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  // Links PRIMEIRO, guardados fora do texto: se a ênfase rodasse antes, um "_"
  // ou "*" dentro da URL virava <em> e quebrava o href.
  // Só http(s) e mailto viram link. Qualquer outro esquema (javascript:,
  // data:, …) fica como texto puro, sem <a>.
  const links: string[] = [];
  html = html.replace(/\[(.+?)\]\((.+?)\)/g, (match, label: string, url: string) => {
    if (!SAFE_URL.test(url.trim())) return match;
    links.push(
      `<a href="${url.trim()}" target="_blank" rel="noopener noreferrer" class="text-blue-500 hover:underline">${label}</a>`,
    );
    return `${LINK_MARK}${links.length - 1}${LINK_MARK}`;
  });

  // Ênfase exige o marcador colado no texto e fora de palavra: `snake_case_var`
  // e `2 * 3 * 4` ficam como estão.
  html = html.replace(/\*\*(?!\s)(.+?)(?<!\s)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/(^|[^\w])__(?!\s)(.+?)(?<!\s)__(?!\w)/gm, "$1<strong>$2</strong>");
  html = html.replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])/gm, "$1<em>$2</em>");
  html = html.replace(/(^|[^\w_])_(?!\s)([^_\n]+?)(?<!\s)_(?![\w_])/gm, "$1<em>$2</em>");

  html = html.replace(
    new RegExp(`${LINK_MARK}(\\d+)${LINK_MARK}`, "g"),
    (_, i: string) => links[Number(i)] ?? "",
  );

  // Itens de lista são concatenados SEM "\n" entre si (com whitespace-pre-line
  // cada "\n" dentro do <ul> viraria uma linha em branco). Linhas de texto
  // continuam separadas por "\n".
  const out: string[] = [];
  let list: string[] | null = null;
  const closeList = () => {
    if (!list) return;
    out.push(`<ul class="ml-4 list-disc">${list.join("")}</ul>`);
    list = null;
  };
  for (const line of html.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("- ")) {
      (list ??= []).push(`<li>${trimmed.substring(2)}</li>`);
      continue;
    }
    // Linha em branco dentro de uma lista não a encerra.
    if (list && trimmed === "") continue;
    closeList();
    out.push(trimmed ? line : "");
  }
  closeList();

  // Um bloco <ul> já quebra a linha sozinho: não leva "\n" em volta.
  return out
    .map((part, i) => {
      const next = out[i + 1];
      if (next === undefined) return part;
      return part.startsWith("<ul") || next.startsWith("<ul") ? part : `${part}\n`;
    })
    .join("");
}
