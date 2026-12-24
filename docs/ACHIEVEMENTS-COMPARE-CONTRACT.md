# Contrato — Comparação nas conquistas (aba Comparar)

Frente 1 (Dados) — 23/12/2026. Pedido do Pablo em 23/12/2026: "Adicione comparação
nas conquistas também" — o mesmo conceito da aba Comparar, aplicado ao hub de
conquistas ("Caça-conquistas").

Este documento é o contrato que a Frente 2 usa para construir a interface.
Nada aqui inventa dados: todo campo existe no código citado. Arquivos-base:

- `api/steam.ts` — op `achievements-hub` (`handleAchievementsHub`)
- `client/src/api.ts:663-720` — tipos `HubAchievement`, `HubGame`,
  `AchievementsHubResponse` e `getAchievementsHub`
- `client/src/AchievementHub.tsx` — derivação do resumo (client-side)
- `client/src/CompareView.tsx` — padrão de seleção (2–4 perfis, salvos +
  amigos via op `friends`) e selo "melhor" (`winners()`, `CompareRow`,
  `BEST_BADGE`)

Regras fixas: sem dados fictícios; nada toca no app do Muse (decisão do
Pablo em 22/12/2026); `client/src/card.ts` / `matchCard.ts` (Canvas)
intactos.

---

## 1. Auditoria — o que o `AchievementsHubResponse` realmente tem

### 1.1 O que o servidor devolve (sem resumo)

`POST /api/steam` `{ op: "achievements-hub", steamId, appids, apiKey? }`
retorna **só** isto (`AchievementsHubResponse`, `client/src/api.ts:684`):

| Campo | Tipo | Significado |
|---|---|---|
| `games` | `HubGame[]` | Um item por appid pedido, na ordem pedida |
| `covered` | `number` | Jogos com dados (`error === null`) |
| `requested` | `number` | Appids pedidos pelo cliente |

**O servidor NÃO devolve nenhum campo de resumo.** Conclusão %, jogos
perfeitos, "quase lá", pontos de raridade, conquista mais rara e próximas
fáceis são todos derivados no cliente, em `client/src/AchievementHub.tsx`
(useMemo `stats`, ~linhas 160–230). A comparação deve derivar os mesmos
números, com as mesmas fórmulas, por perfil.

`HubGame` (`client/src/api.ts:675`):

| Campo | Tipo | Significado |
|---|---|---|
| `appid` | `number` | Appid Steam do jogo |
| `name` | `string` | `gameName` do schema; `"App {appid}"` quando o schema falha (o servidor resolve via appdetails da loja, best-effort, só para jogos sem dados) |
| `unlocked` | `number` | Conquistas desbloqueadas (0 quando há erro) |
| `total` | `number` | Total de conquistas do jogo (0 quando há erro) |
| `error` | `string \| null` | Motivo em português quando o jogo falhou; `null` = dados OK |
| `achievements` | `HubAchievement[]` | Todas as conquistas do jogo (vazio quando há erro) |

`HubAchievement` (`client/src/api.ts:663`):

| Campo | Tipo | Significado |
|---|---|---|
| `apiname` | `string` | Nome interno da conquista na Steam |
| `displayName` | `string` | Nome de exibição (schema; ou o `apiname`) |
| `description` | `string \| null` | Descrição (schema) |
| `iconUrl` | `string \| null` | Ícone colorido (schema `icon`) |
| `iconGrayUrl` | `string \| null` | Ícone cinza p/ bloqueada (schema `icongray`) |
| `achieved` | `boolean` | Desbloqueada? |
| `unlockTime` | `number \| null` | Epoch segundos do desbloqueio; `null` quando 0 / sem desbloqueio |
| `globalPct` | `number \| null` | % global de desbloqueio (0–100); `null` quando a Steam não devolveu |

### 1.2 O resumo derivado no cliente (o que a comparação reutiliza)

Definições exatas, copiadas de `client/src/AchievementHub.tsx`:

- **Candidatos do hub:** `dashboard.games.filter(g => g.playtimeForever > 0).slice(0, HUB_GAMES)`
  com `HUB_GAMES = 20`. A biblioteca já vem ordenada por horas (decrescente)
  do servidor. `appids` = os appids desses candidatos.
- **Cobertos:** `covered = hub.games.filter(g => !g.error && g.total > 0)`.
  **Sem dados:** `noData = hub.games.filter(g => g.error || g.total === 0)`.
- **Conclusão %:** `overallPct = totalUnlocked / totalAchievements * 100`,
  onde `totalUnlocked = Σ covered.unlocked` e
  `totalAchievements = Σ covered.total`. Se `totalAchievements === 0`,
  `overallPct = 0`. Exibição: `formatPct(overallPct / 100)` (`./format`,
  recebe fração 0–1). Subtexto: `"{totalUnlocked} de {totalAchievements}
  conquistas"`.
- **Jogos perfeitos:** `perfect = covered.filter(g => g.unlocked === g.total)`.
  Métrica comparável: `perfect.length`, com subtexto `"de {covered.length}
  analisados"`.
- **"Quase lá":** `almost` = jogos cobertos com `pct >= ALMOST_MIN_PCT (80)`
  e `pct < 100`, onde `pct = unlocked / total * 100`; ordenados por
  `missing` crescente (`missing = total - unlocked`) e depois `pct`
  decrescente. Métrica comparável: `almost.length`.
- **Pontos de raridade:** `rarityPointsTotal = Σ rarityPoints(a.globalPct)`
  sobre as conquistas **desbloqueadas** dos jogos cobertos.
  `rarityPoints(globalPct)` (`AchievementHub.tsx`, exportada):
  `globalPct === null → 0`; senão
  `min(500, max(1, round(100 / max(globalPct, 0.2))))`.
  Ex.: 50% → 2 pts; 10% → 10 pts; 1% → 100 pts; ≤ 0,2% → 500 pts.
- **Conquista mais rara:** `rarest` = a conquista desbloqueada com o
  **menor** `globalPct` não-nulo entre os jogos cobertos.
  Tipo interno `RarestEntry { achievement: HubAchievement, gameName: string,
  appid: number }`. Exibição do %: `formatGlobalPct(pct)` (privada em
  `AchievementHub.tsx` — a Frente 2 precisa exportá-la ou replicá-la:
  `< 1%` → 2 casas decimais, senão 1 casa, formato pt-BR, ex. `0,37%` /
  `12,5%`). Se nenhuma conquista desbloqueada tem `globalPct`, `rarest =
  null`.
- **Próximas fáceis:** `easyNext` = até `EASY_NEXT_COUNT = 8` conquistas
  **bloqueadas** com `globalPct` não-nulo, só de jogos "quase lá",
  ordenadas por `globalPct` decrescente. **Não é métrica comparável**
  (é uma lista de tarefas por perfil) — **fora do contrato da comparação**.
- **Nome de exibição do jogo:** `displayName = dashboard.games[appid]?.name
  ?? hubGame.name`. O nome da biblioteca vence (o hub devolve
  `"App {appid}"` quando o schema falha; o fallback cobre cache antigo).

### 1.3 Cache já existente (reutilizar, não recriar)

- react-query: `queryKey: ["achievements-hub", steamId, appidsKey]`,
  `staleTime: 30 * 60 * 1000`, `refetchOnWindowFocus: false`, `retry: false`,
  `initialData` / `initialDataUpdatedAt` vindos de `loadCachedAchievementsHub`
  (`AchievementHub.tsx:133-153`).
- localStorage: `loadCachedAchievementsHub` / `saveCachedAchievementsHub`
  (`client/src/api.ts:916-950`), chave
  `` `monitor-steam:achievements-hub:${steamId}` `` — um payload por
  SteamID64, com `{ savedAt, hub }`.

---

## 2. Contrato da comparação

### 2.1 Fonte de dados por perfil (regra central)

Para cada perfil selecionado (2–4, mesmos `SteamUser` da aba Comparar —
salvos + amigos via op `friends`, com a chave do perfil ativo para os
amigos):

1. O dashboard do perfil já é buscado pela aba Comparar
   (`useQueries`, `queryKey: ["dashboard", steamId]`, cache compartilhado
   com o monitor — não buscar de novo).
2. Derivar os `appids` **desse perfil**: os top 20 jogos dele com
   `playtimeForever > 0` (mesma regra da seção 1.2). **Os appids são por
   perfil — nunca reutilizar os appids do perfil ativo para outro perfil.**
3. Buscar o hub **por perfil**, com o mesmo `getAchievementsHub({ steamId,
   appids, apiKey })`, em `useQueries` (um query por perfil), com a mesma
   `queryKey` `["achievements-hub", steamId, appidsKey]`, `staleTime` de
   30 min e `initialData` do `loadCachedAchievementsHub(steamId)`.
   A query do hub só é habilitada (`enabled`) quando o dashboard daquele
   perfil já resolveu (`appids.length > 0 && !dashboard.isPrivate`).
4. Derivar o resumo de cada perfil com as fórmulas da seção 1.2, sem
   alteração. Reutilizar `rarityPoints` (já exportada) e `formatGlobalPct`
   (exportar ou replicar — ver 1.2).

### 2.2 (a) Métricas de resumo, lado a lado

Uma tabela no mesmo formato da aba Comparar (`CompareRow` + `ValueCell` +
`BEST_BADGE`, `CompareView.tsx`), uma linha por métrica, uma coluna por
perfil. Valores comparáveis = número por coluna (`number | null`);
`null` = sem valor comparável (não entra no selo, não é zero).

| Linha | Valor comparável (nº p/ o selo) | Célula (o que exibir) |
|---|---|---|
| Conclusão | `overallPct` (0–100) | `formatPct(overallPct / 100)` + subtexto `"{totalUnlocked} de {totalAchievements} conquistas"` |
| Jogos perfeitos | `perfect.length` | `perfect.length` + subtexto `"de {covered.length} analisados"` |
| Quase lá (≥ 80%) | `almost.length` | `almost.length` + subtexto `"jogos quase lá"` |
| Pontos de raridade | `rarityPointsTotal` | `rarityPointsTotal.toLocaleString("pt-BR")` + subtexto `"pontos de raridade"` |
| Conquista mais rara | `rarest.achievement.globalPct` (**menor vence** — ver 2.4) | `displayName` + subtexto `"{gameName} · {formatGlobalPct(globalPct)} dos jogadores têm"`; se `rarest === null`, exibir `"—"` e valor `null` |
| Jogos analisados (cobertura, sem selo) | — (informativo, sem `values` p/ selo) | `"{covered.length} de {requested} jogos com dados"` |

Condições de `null` (perfil sem valor comparável na linha):

- Perfil sem nenhum dado de conquistas (`covered.length === 0`): **todas**
  as linhas acima têm valor `null` e a célula mostra `"sem dados"` (ver 4).
  Não usar 0 — 0% de conclusão de quem não tem dados não é comparável com
  0% de quem tem dados e não desbloqueou nada.
- Linha "Conquista mais rara": `null` quando `rarest === null` (nenhuma
  conquista desbloqueada com `globalPct`).

### 2.3 (b) Comparação por jogo

- **Linhas = interseção dos jogos cobertos de todos os perfis
  selecionados**: um jogo só aparece se `error === null && total > 0` em
  **cada** perfil selecionado (mesmo `appid`).
- **Célula por perfil:** `"{unlocked} de {total}"` + `formatPct(pct / 100)`,
  com `pct = unlocked / total * 100` daquele perfil. Nome do jogo =
  `displayName` (nome da biblioteca; os nomes são iguais entre perfis —
  usar o do primeiro perfil que tiver o jogo na biblioteca).
- **"Sem dados", nunca zero inventado:** como as linhas são a interseção,
  toda célula tem dados por construção. Se a Frente 2 optar por mostrar
  também jogos fora da interseção (ex.: união), a célula do perfil sem
  dados **deve** exibir `"sem dados"` e valor `null` — nunca `0%` nem
  `0 de N`. Casos que geram "sem dados" num perfil: jogo fora do top 20
  dele por horas, jogo com `error` (sem conquistas / "Detalhes do jogo"
  não públicos / timeout) ou `total === 0`.
- **Interseção vazia:** mostrar estado vazio —
  `"Nenhum jogo em comum com dados de conquistas entre os perfis
  selecionados."` Não é erro.
- **Limitação de escopo (documentar na UI, em nota de rodapé):** o hub
  cobre só os top 20 jogos por horas de cada perfil, então um jogo que
  dois perfis possuem pode ficar fora da comparação se estiver fora do
  top 20 de um deles. A comparação herda esse recorte — não é bug.
- Ordenação sugerida das linhas: maior % média primeiro (ou por nome;
  decisão da Frente 2 — o hub individual ordena por % com `GameSort`).

### 2.4 (c) Regra do selo "melhor" por linha

**Reutilizar exatamente `winners(values)` de `CompareView.tsx`:**

```ts
// values: (number | null)[] — um por coluna; null = sem valor comparável.
function winners(values: (number | null)[]): boolean[] {
  const present = values.filter((v): v is number => v !== null);
  if (present.length < 2) return values.map(() => false); // MIN_COMPARE = 2
  const max = Math.max(...present);
  return values.map((v) => v !== null && v === max);
}
```

- **Maior valor vence** em todas as linhas numéricas (conclusão %,
  desbloqueadas/total implícito, nº de perfeitos, nº de "quase lá",
  pontos de raridade, % por jogo).
- **Empate = selo nos dois** (ou em todos os empatados): `v === max` marca
  cada coluna empatada.
- **Selo só quando ≥ 2 perfis têm valor comparável** na linha
  (`present.length < MIN_COMPARE` → nenhum selo).
- **Exceção — conquista mais rara: menor % global vence.** Inverter a
  comparação só nessa linha: o vencedor é o menor `globalPct` não-nulo
  (a conquista mais rara entre os perfis). Empate no % → selo em todos
  os empatados. Se menos de 2 perfis têm `rarest` não-nulo → nenhum selo.
  (A Frente 2 implementa um `winnersMin` análogo; não mudar `winners()`.)
- A linha "Jogos analisados" não tem selo (é cobertura, não desempenho).
- Usar o mesmo `BEST_BADGE` ("melhor", troféu, `bg-[var(--amber)]`) e o
  mesmo `ValueCell` (destaque `bg-[var(--accent)]/10`) da aba Comparar.

---

## 3. Avaliação de custo — reutilizar basta, sem endpoint novo

### 3.1 Custo por chamada (números do código)

- **Um hub = até 20 jogos × 3 chamadas Steam** (`GetPlayerAchievements` +
  `GetSchemaForGame` com chave + `GetGlobalAchievementPercentagesForApp`
  sem chave), 4 jogos em paralelo (`mapLimit(appids, 4, …)` em
  `api/steam.ts`), cada chamada com timeout de 20 s. Jogos sem dados ainda
  custam as 3 tentativas + 1 chamada best-effort ao appdetails da loja
  (não é API com chave).
- **Um dashboard = 3 chamadas Steam com chave** (`GetPlayerSummaries` +
  `GetOwnedGames` + `GetSteamLevel`) + até 24 chamadas ao appdetails da
  loja (metadados, 4 em paralelo).
- **Pior caso frio, 4 perfis:** 4 dashboards (12 chamadas com chave) +
  4 hubs (≤ 80 com chave + ≤ 80 sem chave) = **≤ 92 chamadas com chave +
  ≤ 80 sem chave**, mais appdetails. Na prática menos: jogos sem conquistas
  falham rápido e nem todo perfil tem 20 jogos com horas.
- **Tempo:** `vercel.json` fixa `maxDuration: 60` em `api/steam.ts`. As 4
  chamadas de hub partem em paralelo do cliente (`useQueries`) — o tempo
  de parede é o do hub mais lento, não a soma. Um hub = 20 jogos / 4 em
  paralelo = 5 ondas; cada onda dura o tempo de 1 chamada Steam (em geral
  < 2 s). O hub individual já opera nesse envelope em produção; 4 em
  paralelo não mudam o teto por chamada.
- **Taxa da Steam:** o limite documentado da Steam Web API é de **100.000
  chamadas/dia por chave**. O pior caso frio acima (≤ 92 com chave) é
  **< 0,1% da cota diária**. Não há limite oficial por minuto publicado
  pela Steam — não inventar um. Se a Steam devolver 429, o servidor já
  responde `429 steam_rate_limited` e o cliente mostra a mensagem de
  "tenta de novo em alguns minutos" (ver 4).
- **Cache (por que o custo frio é raro):** `staleTime` de 30 min no
  react-query + `localStorage` por SteamID64. Reabrir a comparação dentro
  de 30 min = **zero chamadas** de hub; trocar de perfis só busca os hubs
  que ainda não estão em cache. O dashboard já é compartilhado com o
  monitor pela mesma `queryKey`.

### 3.2 Recomendação: **NÃO criar endpoint novo**

**Não.** Reutilizar `getAchievementsHub` por perfil + o cache existente
(react-query 30 min + localStorage por steamid) basta para 2–4 perfis.
Motivos:

1. O custo frio total (≤ 92 chamadas com chave) é desprezível perto da
   cota diária da Steam e cabe no `maxDuration: 60` da function.
2. Um op novo no servidor (ex.: `achievements-hub-compare`) só moveria as
   mesmas N chamadas para dentro de uma function — não reduziria o número
   de chamadas à Steam, e pioraria o tempo (as chamadas passariam a ser
   sequenciais por perfil dentro de uma única function, somando em vez de
   paralelizar no cliente) e o cache (o payload agregado não caberia no
   cache por steamid que já existe).
3. A única dependência nova é de ordem: o hub de cada perfil precisa do
   dashboard daquele perfil antes (para os top 20 appids) — resolvido no
   cliente com `enabled` (ver 2.1), sem mudar o servidor.
4. O padrão já existe e funciona: a aba Comparar já faz `useQueries` com
   um dashboard por perfil + um Deadlock por perfil; o hub por perfil é o
   mesmo formato.

---

## 4. Estados de erro / indisponibilidade que a UI precisa cobrir

Por coluna (perfil). Reutilizar os tipos de célula da aba Comparar
(`SteamCell`: `loading` / `no-key` / `private` / `error` / `ok`) e
estender com um estado de hub por perfil:

| Estado | Como detectar | O que mostrar na coluna |
|---|---|---|
| Carregando | `hubQuery.isPending && !hubQuery.data` (ou dashboard pendente) | `"Carregando…"` (valores `null`, sem selo) |
| Sem chave | `ApiError` com `code === "missing_api_key"` (400) no dashboard ou no hub | `"Conecte a chave deste perfil pra ver os dados da Steam."` (amigos usam a chave do perfil ativo — sem ela, todas as colunas de amigos caem aqui) |
| Chave inválida | `ApiError` com `code === "invalid_api_key"` (401) | `"Chave deste perfil inválida — conecta outra chave pra ver os dados da Steam."` |
| Perfil / biblioteca não públicos | `dashboard.isPrivate === true` ou `!dashboard.profile` (o hub nem é habilitado: `enabled: … && !dashboard.isPrivate`) | `"Perfil privado."` / `"Perfil só para amigos."` / `"Biblioteca não pública."` (mesmo texto da aba Comparar, usando `friendBySteamId` p/ amigos) |
| "Detalhes do jogo" não públicos (403 por jogo) | Hub retorna 200, mas os jogos vêm com `error` = `"Não consegui ler as conquistas deste jogo (perfil privado ou jogo sem estatísticas)."` | Não é erro da coluna: os jogos afetados caem em `noData` e fora do `covered`. Se **todos** falharem (`covered === 0`), a coluna inteira vira o estado abaixo |
| Perfil sem nenhum dado de conquistas | `covered === 0` (ex.: biblioteca só com Deadlock — `"Este jogo não tem conquistas na Steam."` — ou todos os jogos com erro) | `"Sem dados de conquistas"` — todas as métricas `null` (não zero), sem selo; listar os jogos sem dados com o motivo, como o hub individual faz |
| Sem jogos com horas | `candidates.length === 0` (dashboard sem `playtimeForever > 0`) — hub desabilitado | `"Nenhum jogo com horas registradas pra analisar as conquistas ainda."` |
| Taxa da Steam | `ApiError` com `code === "steam_rate_limited"` (429) | A mensagem do servidor (`"A Steam limitou as requisições por agora. Tenta de novo em alguns minutos."`) + botão "Tentar de novo" (`hubQuery.refetch()`) |
| Timeout / erro genérico | `504 upstream_timeout` / `500 internal_error` / `502 steam_error` | `err.message` + botão "Tentar de novo" |
| Interseção vazia (por jogo) | Nenhum appid coberto por todos os perfis | `"Nenhum jogo em comum com dados de conquistas entre os perfis selecionados."` (estado vazio, não erro) |

Detalhes que a Frente 2 não pode errar:

- O hub **nunca** falha inteiro por causa de um jogo: jogos com erro vêm
  com `error` preenchido e `achievements: []`. Só erros de request
  (chave, 429, timeout) derrubam o hub todo — e esses chegam como
  `ApiError`, não como `HubGame.error`.
- `covered === 0` não é `overallPct === 0` comparável: `overallPct` é 0
  por divisão vazia, mas o valor comparável é `null` (ver 2.2).
- Amigo com perfil privado mostra nome/avatar no cabeçalho (vem da lista
  de amigos) e `"perfil privado"` na coluna — mesmo comportamento da aba
  Comparar. O hub dele não é buscado (dashboard `isPrivate` desabilita).
- O botão "Atualizar" do hub individual (`hubQuery.refetch()`) tem
  equivalente por perfil na comparação; um "atualizar tudo" refaz os hubs
  dos perfis selecionados (respeitando o cache de 30 min só se for
  `refetch` explícito).

---

## 5. Checklist para a Frente 2

1. [ ] Reutilizar a seleção de perfis da aba Comparar (2–4, salvos +
    amigos, `MIN_COMPARE = 2`, `MAX_COMPARE = 4`, `toggleUser`).
2. [ ] Por perfil selecionado: dashboard (cache existente) → top 20
    appids próprios → `getAchievementsHub` via `useQueries` com
    `queryKey: ["achievements-hub", steamId, appidsKey]`,
    `staleTime` 30 min, `initialData` de `loadCachedAchievementsHub`,
    `enabled` só após o dashboard.
3. [ ] Salvar o cache local por perfil após cada hub bem-sucedido
    (`saveCachedAchievementsHub(steamId, hub)`, com o guard de
    `dataUpdatedAt` igual ao do `AchievementHub.tsx`).
4. [ ] Derivar o resumo por perfil com as fórmulas da seção 1.2
    (extrair para um helper compartilhado com `AchievementHub.tsx` se
    possível, sem mudar o comportamento do hub individual).
5. [ ] Tabela de resumo (2.2) + tabela por jogo (2.3), com `winners()` e
    `winnersMin` (2.4) e o `BEST_BADGE` existente.
6. [ ] Todos os estados da seção 4, por coluna.
7. [ ] **Não** incluir "Próximas fáceis" na comparação (lista por perfil,
    fora do contrato).
8. [ ] **Não** tocar em `api/steam.ts`, `client/src/card.ts`,
    `client/src/matchCard.ts` nem no app do Muse.
9. [ ] Nota de rodapé: escopo = top 20 jogos por horas de cada perfil;
    pontos de raridade = 100 ÷ % global por conquista (teto 500; sem %
    global, 0); dados da API oficial da Steam, precisam dos "Detalhes do
    jogo" públicos.
