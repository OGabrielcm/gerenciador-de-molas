# ttl-tasks — Skill para criar e listar tasks no Molas Kanban

Use esta skill quando Gabriel pedir para criar, listar ou consultar tasks/cards no board dele em **true-to-life-draw.vercel.app**.

## Configuração

A skill requer a variável de ambiente `TTL_API_KEY` disponível no ambiente do agente.  
Endpoint base: `https://true-to-life-draw.vercel.app`

Verifique antes de usar:

```bash
echo $TTL_API_KEY | head -c 8  # deve mostrar os primeiros 8 chars da key
```

---

## Operações disponíveis

### 1. Listar tracks e colunas

**Sempre** chame isso primeiro: `track` é obrigatório ao criar uma task e precisa ser o UUID de uma área existente.

```bash
curl -s "https://true-to-life-draw.vercel.app/api/tracks" \
  -H "Authorization: Bearer $TTL_API_KEY"
```

Retorna:

```json
{
  "tracks": [{ "id": "uuid", "name": "Trabalho", "order": 0 }, ...],
  "columns": [{ "id": "backlog", "name": "Backlog", "order": 0, "track_id": "uuid" }, ...]
}
```

**Colunas válidas de uma área:** as colunas com `track_id` igual ao UUID da área; se a área não tiver nenhuma, valem as colunas globais (`track_id: null`, normalmente `backlog`, `todo`, `inprogress`, `review`, `done`). A primeira (menor `order`) é a padrão; a última é a de "concluído".

---

### 2. Criar task

```bash
curl -s -X POST "https://true-to-life-draw.vercel.app/api/tasks" \
  -H "Authorization: Bearer $TTL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Título da task",
    "col": "backlog",
    "track": "UUID_DO_TRACK",
    "prio": "Média",
    "type": "Task",
    "desc": "Descrição opcional",
    "date": "2026-06-15"
  }'
```

**Campos obrigatórios:** `title` e `track`

**Valores válidos:**

- `track`: UUID de uma área retornada por `/api/tracks` — obrigatório, nunca mande vazio
- `col`: ID de uma coluna válida para a área (ver seção 1). Se omitido, a API usa a primeira coluna da área
- `prio`: `Alta` | `Média` | `Baixa`
- `type`: `Task` | `Goal`
- `date`: formato `YYYY-MM-DD` (opcional)

Valores inválidos retornam **400** com a lista do que é aceito (áreas ou colunas válidas) — corrija e reenvie; não tente adivinhar.

Retorna a task criada com `id` e todos os campos.

---

### 3. Listar tasks

```bash
# Todas as tasks
curl -s "https://true-to-life-draw.vercel.app/api/tasks" \
  -H "Authorization: Bearer $TTL_API_KEY"

# Filtrar por coluna
curl -s "https://true-to-life-draw.vercel.app/api/tasks?col=backlog" \
  -H "Authorization: Bearer $TTL_API_KEY"

# Filtrar por prioridade
curl -s "https://true-to-life-draw.vercel.app/api/tasks?prio=Alta" \
  -H "Authorization: Bearer $TTL_API_KEY"

# Filtrar por área
curl -s "https://true-to-life-draw.vercel.app/api/tasks?track=UUID_DO_TRACK" \
  -H "Authorization: Bearer $TTL_API_KEY"

# Tasks estreladas (starred=false lista as não estreladas)
curl -s "https://true-to-life-draw.vercel.app/api/tasks?starred=true" \
  -H "Authorization: Bearer $TTL_API_KEY"
```

---

> Editar ou concluir tasks não está disponível via REST: use as tools `update_task` e `complete_task` do servidor MCP (`/api/mcp`), se ele estiver conectado.

---

## Comportamento padrão ao criar tasks

Se Gabriel não especificar:

- **col** → omitir (a API usa a primeira coluna da área)
- **prio** → usar `Média`
- **type** → usar `Task`
- **track** → chamar `/api/tracks` primeiro e escolher a área pelo nome se o contexto for claro; se não for, perguntar em qual área colocar. Nunca criar sem `track` (card sem área válida fica invisível no board)

---

## Exemplos de uso em conversa

**Gabriel:** "Cria uma task para revisar o relatório mensal, prioridade alta"

```bash
# 1. Buscar tracks
curl -s ".../api/tracks" -H "Authorization: Bearer $TTL_API_KEY"
# 2. Criar na primeira coluna da área (col omitido) com prio Alta
curl -s -X POST ".../api/tasks" \
  -H "Authorization: Bearer $TTL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"Revisar relatório mensal","prio":"Alta","track":"<uuid-trabalho>"}'
```

**Gabriel:** "Quais tasks estão in progress?"

```bash
# col é o ID real da coluna na área (confira em /api/tracks)
curl -s ".../api/tasks?col=inprogress" -H "Authorization: Bearer $TTL_API_KEY"
```

---

## Instalação na VPS (Hermes)

Adicione ao `~/.bashrc` ou `~/.zshrc` do agente na VPS:

```bash
export TTL_API_KEY="<valor_da_key>"
```

Ou configure no `claude.json` / variáveis de ambiente do processo do agente.

A skill em si não precisa de dependências — usa apenas `curl` que já está disponível em qualquer Linux.
