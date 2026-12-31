# Monitor Steam (standalone) — API Contract

Backend Vercel (Serverless Functions, Node, TypeScript, **zero runtime
dependencies** — só `fetch` nativo) para a versão standalone do app
Monitor Steam. Portado de `~/workspace/ts-spaces/monitor-steam/server/src/actions.ts`
(`getDashboard`, `getAchievements`, `getDeadlockStats`,
`getMatchCardSounds`, `ResolveVanityURL`).

O cliente tipado que consome esta API é `client/src/api.ts` — ele exporta
as mesmas funções que o cliente antigo usava e os mesmos tipos de resposta.

> **Regra de ouro — chave da Steam:** a chave **nunca** aparece no código,
> em exemplos, em logs ou em nenhuma resposta. Ela vem de
> `process.env.STEAM_API_KEY` no servidor, do corpo da requisição
> (`apiKey`) quando o usuário a digita no app, ou da chave guardada na
> conta do usuário (criptografada com AES-256-GCM no Redis, ver
> `server/steamKeys.ts` e a seção `POST /api/auth`). A chave do corpo
> nunca é registrada em log e nunca é devolvida na resposta — o cliente
> só recebe `hasStoredKey: boolean`.

## Base URL

Mesma origem do deploy Vercel por padrão (`/api/steam`, `/api/deadlock`).
Se o frontend for servido de outra origem, use `setApiBase(url)` em
`client/src/api.ts`. A API responde `Access-Control-Allow-Origin: *`.

## Como a chave é resolvida

Ordem, em todos os endpoints que usam a Steam Web API:

1. `apiKey` no corpo da requisição (quando informada e não vazia);
2. chave guardada da conta da sessão para aquele `steamId`
   (`msauth:steamkey:<accountId>:<steamId>`, AES-256-GCM — ver
   `server/steamKeys.ts`);
3. `process.env.STEAM_API_KEY` (variável de ambiente do projeto Vercel);
4. qualquer outra chave guardada da mesma conta, a do perfil ativo
   primeiro (amigos na comparação, nome vanity) — nunca a de outra conta;
5. se nenhuma existir → erro `400 missing_api_key`.

A chave do usuário digitada no app continua valendo por chamada: o cliente
a guarda no `localStorage` dele (como o app original guardava no banco do
espaço) e a envia em cada chamada. Além disso, quando o usuário cola a
chave no app ela também é guardada na conta (`save-steam-key`, seção
`POST /api/auth`) — criptografada no servidor — e passa a valer em
qualquer aparelho depois do login, sem precisar colar de novo.

## Envelope de erro (todos os endpoints)

Qualquer falha de validação ou de upstream retorna HTTP ≠ 2xx com:

```json
{
  "error": {
    "code": "invalid_api_key",
    "message": "chave inválida"
  }
}
```

| HTTP | `code` | Quando |
| --- | --- | --- |
| 400 | `missing_api_key` | sem chave (nem guardada, nem env, nem body) onde ela é obrigatória |
| 400 | `invalid_api_key` | `save-steam-key` com chave fora do formato (32 hex) ou recusada pela Steam |
| 400 | `invalid_steamid` | `steamId` ausente ou diferente de 17 dígitos |
| 400 | `invalid_appid` | `appid` ausente / não inteiro positivo |
| 400 | `invalid_account_id` | `accountId` inválido em `op=stats` |
| 400 | `invalid_hero_id` / `invalid_match_id` / `invalid_variant` | parâmetro inválido em `op=sounds` |
| 400 | `missing_input` / `input_too_long` / `unrecognized_profile` | `op=resolve` com input inválido |
| 400 | `unknown_op` | `op` desconhecido |
| 401 | `invalid_api_key` | Steam respondeu 401/403 — **mensagem fixa: `"chave inválida"`** |
| 401 | `not_authenticated` | sem cookie de sessão ou sessão expirada (`/api/auth`, `/api/steam`, `/api/deadlock`) |
| 403 | `account_pending` / `account_rejected` | conta aguardando aprovação / rejeitada pelo admin |
| 502 | `steam_unavailable` | `save-steam-key` não conseguiu verificar a chave com a Steam (rede/timeout) — nada foi guardado |
| 503 | `key_storage_not_configured` | `save-steam-key` sem `STEAM_KEY_ENCRYPTION_SECRET` no servidor — a chave continua valendo só no navegador |
| 403 | `forbidden` | não-admin em op de admin (`/api/auth`) |
| 403 | `library_not_public` | perfil público mas a biblioteca não está pública ("Detalhes do jogo") |
| 403 | `friends_list_private` | lista de amigos privada (`op: "friends"` — "Amigos" não está público) |
| 404 | `user_not_found` | `approve`/`reject`/`set-role` de id inexistente |
| 409 | `email_taken` | e-mail já cadastrado (`register`) |
| 429 | `too_many_attempts` | rate limit de login/cadastro |
| 503 | `auth_not_configured` | Redis de autenticação não existe (falta criar no painel da Vercel) |
| 404 | `profile_not_found` | Steam não encontrou o perfil |
| 404 | `vanity_not_found` | `ResolveVanityURL` sem sucesso |
| 405 | `method_not_allowed` | método HTTP errado |
| 429 | `steam_rate_limited` | Steam limitou as requisições |
| 502 | `steam_error` | Steam respondeu outro erro HTTP |
| 504 | `upstream_timeout` | upstream demorou demais (timeout interno ~20–30s) |
| 500 | `internal_error` | erro inesperado (sem detalhes vazados) |

Erros **dentro** de uma resposta 200 (campos `error: string | null`) existem
em `achievements` e em `deadlock` `op=stats` / `op=sounds`, copiando o
comportamento original: a chamada "funcionou", mas aquele dado específico
não está disponível (ex.: conquistas privadas, herói sem falas). O cliente
deve checar esses campos.

---

## `POST /api/steam`

`Content-Type: application/json`. Corpo: `{ "op": "...", ... }`.
Todos os campos de tempo são os da Steam: `timeCreated`/`lastLogoff`/
`rtimeLastPlayed` em **segundos epoch**; `updatedAt`/`asOf` em ISO 8601.

### `op: "dashboard"` — perfil + biblioteca

Replica `getDashboard` (lido ao vivo da Steam a cada chamada — **não há
cache nem banco**; `refreshSteam` é a mesma chamada, ver abaixo).

Request:

```json
{
  "op": "dashboard",
  "steamId": "76561199009613828",
  "apiKey": "OPCIONAL — só se não houver STEAM_API_KEY no servidor"
}
```

Response `200` — nomes de campo **idênticos** ao `dashboardResponse`
zod do original (`server/src/actions.ts`, linhas ~440–560):

```json
{
  "configured": true,
  "steamId": "76561199009613828",
  "isPrivate": false,
  "profile": {
    "personaName": "Pabim",
    "avatarUrl": "https://avatars.steamstatic.com/..._full.jpg",
    "profileUrl": "https://steamcommunity.com/profiles/76561199009613828/",
    "personaState": 1,
    "currentAppid": 1422450,
    "currentGameName": "Deadlock",
    "level": 23,
    "country": "BR",
    "timeCreated": 1576100000,
    "lastLogoff": 1766000000,
    "updatedAt": "2026-12-21T12:00:00.000Z"
  },
  "games": [
    {
      "appid": 1422450,
      "name": "Deadlock",
      "playtimeForever": 14880,
      "playtime2weeks": 3540,
      "rtimeLastPlayed": 1766000000,
      "capsuleUrl": "https://cdn.cloudflare.steamstatic.com/steam/apps/1422450/library_600x900_2x.jpg",
      "heroUrl": "https://cdn.cloudflare.steamstatic.com/steam/apps/1422450/library_hero.jpg",
      "genres": ["Action", "Shooter"],
      "shortDescription": "Deadlock is a multiplayer game in early development.",
      "metacritic": null,
      "releaseDate": "23 Aug, 2024",
      "isFree": true,
      "achievementsUnlocked": null,
      "achievementsTotal": null
    }
  ],
  "snapshots": [],
  "daily": [],
  "status": {
    "key": "steam",
    "asOf": "2026-12-21T12:00:00.000Z",
    "attemptedAt": "2026-12-21T12:00:00.000Z",
    "running": false,
    "late": false,
    "runningUntil": null,
    "error": null,
    "items": {}
  }
}
```

Detalhes do contrato:

- `games` ordenado por `playtimeForever` desc (como o original servia).
  `playtimeForever` / `playtime2weeks` em **minutos**.
- `profile` é `null` quando a Steam não devolve o jogador (nesse caso a
  chamada retorna `404 profile_not_found` em vez de 200).
- `isPrivate` (campo **novo**): `true` quando
  `communityvisibilitystate != 3`. Nesse caso a resposta vem com os dados
  do perfil e `games: []` — o cliente deve mostrar um aviso ("perfil
  privado") em vez de inventar números. Não há erro HTTP nesse caso.
- `status` replica o shape do `refreshStatusSchema` do space-sdk. Como
  não há cache, toda chamada é uma leitura fresca: `running: false`,
  `error: null`, `asOf`/`attemptedAt` = hora da chamada. O cliente pode
  continuar lendo `dashboard.status.error` como antes.
- `achievementsUnlocked` / `achievementsTotal` são sempre `null` aqui: no
  original eles vinham do cache do banco, alimentado por `getAchievements`.
  O cliente deve mesclar o resultado de `op: "achievements"` no jogo
  correspondente quando o usuário abrir o detalhe.
- `genres` é `string[]` (o original guardava JSON-text no banco e fazia
  parse na leitura; aqui já sai parseado).
- Metadados da loja (`genres`, `shortDescription`, `metacritic`,
  `releaseDate`, `isFree`, via `store.steampowered.com/api/appdetails`,
  `l=portuguese&cc=BR`) são buscados para os 24 jogos mais relevantes
  (por `playtime2weeks`, depois `playtimeForever`); falha é best-effort e
  deixa os campos `null`/`[]`.
- `games` vem só de `GetOwnedGames`: a biblioteca é os jogos que a conta
  POSSUI. Jogos da biblioteca compartilhada (Steam Families) não entram —
  a API não os devolve, e as horas deles não podem ser puxadas
  automaticamente (ver histórico: recurso removido em 21/12/2026 por
  decisão do usuário, por funcionar só pela metade).

#### Imagens — URLs diretas do Steam CDN (sem proxy)

`avatarUrl`, `capsuleUrl` e `heroUrl` são URLs diretas do Steam CDN, que
envia `Access-Control-Allow-Origin: *`, e `card.ts`/`matchCard.ts` já usam
`img.crossOrigin = "anonymous"` — por isso **não existe `api/image.ts`**
(não crie um proxy: ele só adicionaria latência e custo).

- Avatar: `player.avatarfull` da Steam, direto.
- Capsule: `https://cdn.cloudflare.steamstatic.com/steam/apps/{appid}/library_600x900_2x.jpg`
  (600×900 real; o arquivo sem `_2x` é só 300×450).
- Hero: `https://cdn.cloudflare.steamstatic.com/steam/apps/{appid}/library_hero.jpg`.
- **Fallback (cliente, no `onError` da `<img>`):** trocar o host
  `cdn.cloudflare.steamstatic.com` por
  `shared.akamai.steamstatic.com/store_item_assets` — mesma ordem do
  `capsuleUrls()`/`heroUrls()` original. O helper
  `steamArtFallbacks(appid)` em `client/src/api.ts` devolve as listas
  completas (`capsule`: `_2x` cloudflare → `_2x` akamai → normal
  cloudflare → normal akamai; `hero`: cloudflare → akamai →
  `capsule_616x353.jpg`).
- Diferença do original: lá, capsule só era buscada para os 40 primeiros
  jogos e hero para os 12 primeiros (economia de blob storage). Aqui não
  há custo de armazenamento, então **todos** os jogos recebem as duas URLs.

#### `snapshots` / `daily` — histórico diário de horas

Um registro por dia (`America/Sao_Paulo`), guardado no Redis em
`hist:hours:<steamId>` (até 730 dias). `daily` é um alias de `snapshots`.
É gravado a cada `dashboard` e também pelo cron, se houver `STEAM_API_KEY`
ou uma chave guardada em uma conta que tenha o perfil.

O cliente junta esses dias com os que já tinha em
`localStorage["monitor-steam:daily-snapshots:<steamId>"]`
(`recordDailySnapshot`) e mostra a **diferença** entre dias seguidos. Dia sem
registro fica vazio no gráfico, nunca zero.

### `op: "achievements"` — conquistas de um jogo

Replica `getAchievements` (`GetPlayerAchievements` + `GetSchemaForGame`).
Sem escrita em banco (o original atualizava o cache do jogo).

Request:

```json
{ "op": "achievements", "steamId": "76561199009613828", "appid": 440, "apiKey": "OPCIONAL" }
```

Response `200`:

```json
{
  "appid": 440,
  "unlocked": 12,
  "total": 30,
  "recent": [
    { "name": "First Blood", "iconUrl": "https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/440/....jpg", "unlockTime": 1766000000 }
  ],
  "error": null
}
```

- `recent`: até 5 conquistas desbloqueadas mais recentes, por
  `unlockTime` desc. `iconUrl` é a URL direta do ícone do schema
  (`meta.icon`); `name` é o `displayName` do schema (ou o `apiname`).
- Quando a Steam nega as conquistas (403 — "Detalhes do jogo" não
  públicos o bastante), a resposta é `200` com `unlocked: null`,
  `total: null`, `recent: []` e `error` com a mensagem original:
  `"A Steam não liberou as conquistas deste perfil. Confere se \"Detalhes do jogo\" está público nas configurações de privacidade."`
- Jogo sem conquistas: `error: "Este jogo não tem conquistas na Steam."`
  (quando a Steam devolve erro contendo "no stats"); outros casos sem
  estatísticas: `"Não consegui ler as conquistas deste jogo (perfil privado ou jogo sem estatísticas)."`

### `op: "achievements-hub"` — conquistas completas de vários jogos (hub "Caça-conquistas")

Um `GetPlayerAchievements` + um `GetSchemaForGame` + um
`GetGlobalAchievementPercentagesForApp` por jogo, até 20 jogos por
chamada (o cliente manda os top 20 por horas). O `GetGlobal...` não
precisa de chave (documentação da Steam); os outros dois precisam.
Jogos que falham (sem conquistas, stats não públicos, timeout) voltam
com `error` naquele jogo em vez de derrubar o hub inteiro.

Request:

```json
{ "op": "achievements-hub", "steamId": "76561199009613828", "appids": [440, 570], "apiKey": "OPCIONAL" }
```

Response `200`:

```json
{
  "games": [
    {
      "appid": 440,
      "name": "Team Fortress 2",
      "unlocked": 12,
      "total": 30,
      "error": null,
      "achievements": [
        {
          "apiname": "TF_FIRST_BLOOD",
          "displayName": "First Blood",
          "description": "Get the first kill in a round.",
          "iconUrl": "https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/440/....jpg",
          "iconGrayUrl": "https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/440/....jpg",
          "achieved": true,
          "unlockTime": 1766000000,
          "globalPct": 48.2
        }
      ]
    }
  ],
  "covered": 1,
  "requested": 2
}
```

- `globalPct` = % global de desbloqueio (0–100) ou `null` quando a Steam
  não devolveu. `iconUrl`/`iconGrayUrl` são as URLs diretas do schema
  (`icon`/`icongray`); `displayName`/`description` vêm do schema (ou o
  `apiname` quando o schema não traz). `name` vem do `gameName` do schema.
  Jogos sem dados (`error` não nulo) têm o nome resolvido via appdetails
  da loja (`/api/appdetails`, um appid por chamada, best-effort) e o
  `error` traz o motivo em português — o cliente ainda resolve o nome
  pela biblioteca quando o payload vem do cache antigo.
- `covered` = jogos com dados (`error === null`); `requested` = appids
  pedidos. `appids` vazio ou inválido → `400 invalid_appids`.
- Cache: sem cache no servidor — o cliente guarda o último payload bom
  em `localStorage["monitor-steam:achievements-hub:<steamId>"]`
  (`loadCachedAchievementsHub` / `saveCachedAchievementsHub` em
  `client/src/api.ts`, mesmo padrão do cache de Deadlock) e usa
  `staleTime` de 30 min no react-query.
- Reuso: a comparação de conquistas (`client/src/AchievementsCompare.tsx`,
  seção "Comparar conquistas" dentro da aba Conquistas) chama este mesmo
  op uma vez por perfil selecionado (2–4), com os top 20 appids próprios
  de cada perfil (derivados do dashboard dele) e o mesmo cache por
  steamid. Nenhum endpoint novo: o resumo (% de conclusão, perfeitos,
  "quase lá", pontos de raridade, mais rara) é derivado no cliente por
  `deriveHubSummary` (`client/src/AchievementHub.tsx`, compartilhado com
  o hub individual).

### `op: "achievements-progress"` — quantas conquistas de quantas (lista "Quase prontas")

Request: `{ "op": "achievements-progress", "steamId", "appids": [1 a 40], "apiKey"? }`
→ `200 { "games": [{ "appid", "unlocked", "total" }], "limited": false }`.

Um `GetPlayerAchievements` por jogo. `total: 0` = jogo sem conquistas. Jogo que
falhou não vem na lista; `limited: true` = a Steam respondeu 429 e o resto do lote
não foi lido. Fora de 1 a 40 appids → `400 invalid_appids`. O cliente guarda o
resultado em `localStorage["monitor-steam:achievements-progress:<steamId>"]` e só
relê jogos jogados desde então ou lidos há mais de 30 dias
(`client/src/achievementMath.ts`).

### `op: "friends"` — lista de amigos do perfil (aba Comparar)

Entregue em 23/12/2026 (Frente 1). `ISteamUser/GetFriendList/v1`
(`relationship=friend`) + `ISteamUser/GetPlayerSummaries/v2` para
resolver nome, avatar e visibilidade de cada amigo. É o que alimenta o
seletor de amigos da aba Comparar — a comparação em si (biblioteca,
horas, conquistas) é feita pelo cliente chamando `op: "dashboard"` /
`op: "achievements"` por amigo, com a mesma chave.

Request:

```json
{ "op": "friends", "steamId": "76561199009613828", "apiKey": "OPCIONAL" }
```

Response `200`:

```json
{
  "steamId": "76561199009613828",
  "total": 2,
  "friends": [
    {
      "steamid": "76561198000000001",
      "name": "Amigo Publico",
      "avatar": "https://avatars.steamstatic.com/76561198000000001_full.jpg",
      "profileUrl": "https://steamcommunity.com/profiles/76561198000000001/",
      "visibility": "public",
      "friendSince": 1700000000
    },
    {
      "steamid": "76561198000000002",
      "name": "Amigo SoAmigos",
      "avatar": "https://avatars.steamstatic.com/76561198000000002_full.jpg",
      "profileUrl": "https://steamcommunity.com/profiles/76561198000000002/",
      "visibility": "friends-only",
      "friendSince": 1710000000
    }
  ]
}
```

Semântica:

- `visibility` vem de `communityvisibilitystate`: `3` → `"public"`,
  `2` → `"friends-only"`, `1` → `"private"`, qualquer outro/ausente →
  `"unknown"`. O cliente deve usar isso para avisar que a biblioteca de
  um amigo privado / só-amigos pode não aparecer no dashboard dele
  (`isPrivate: true` / `403 library_not_public`).
- `friendSince` = epoch segundos de quando a amizade começou
  (`friend_since` do GetFriendList) ou `null` quando a Steam não traz.
  `avatar`/`profileUrl` são `null` quando a Steam não os devolve.
- `friends` vem **na ordem devolvida pela Steam** (ordem em que foram
  adicionados); o cliente ordena por nome se preferir.
- `GetPlayerSummaries` aceita até 100 SteamIDs por chamada — o servidor
  divide a lista em lotes de 100 (4 lotes em paralelo). Amigo sem
  summary devolvido é omitido (nunca se inventa nome/avatar) e `total`
  conta só os amigos devolvidos.
- Lista vazia → `200 { steamId, total: 0, friends: [] }` (não é erro).
- **Lista de amigos privada:** o GetFriendList responde 401, o mesmo
  código de chave inválida. O servidor desambigua com uma sonda barata
  (GetPlayerSummaries do próprio usuário, que só precisa de uma chave
  válida): se a sonda passar, a resposta é `403 friends_list_private`
  com a mensagem em pt-BR orientando a deixar "Amigos" público nas
  configurações de privacidade; se a sonda também falhar, é `401
  invalid_api_key` ("chave inválida") como nos outros ops.
- Rate limit (`429 steam_rate_limited`) e outros erros da Steam (`502
  steam_error`) seguem o envelope padrão. `steamId` inválido → `400
  invalid_steamid`; sem chave → `400 missing_api_key`.
- **Não há `GetOwnedGames` aqui:** a biblioteca de cada amigo só é
  legível quando o perfil dele deixa — e o `dashboard` do amigo já
  trata isso (`isPrivate` / `library_not_public`).

Cliente: `getFriends({ steamId, apiKey? })` em `client/src/api.ts` —
implementado pela Frente 2 (23/12/2026) junto com o seletor da aba
Comparar (`client/src/CompareView.tsx`, seção "Meus amigos da Steam"):
lista os amigos do perfil ativo (avatar + nome, com busca quando são
mais de 8, e selo "privado"/"só amigos" quando a visibilidade não é
pública); o Pablo escolhe 2–4 perfis no total (salvos + amigos) para
comparar na mesma tabela. Cada amigo vira uma coluna virtual (id
`friend:<steamid>`, sem salvar como perfil): o dashboard e o Deadlock
dele são lidos com a chave do perfil ativo. Amigo com perfil privado
mostra nome/avatar no cabeçalho e "Perfil privado." nas colunas Steam
("Perfil só para amigos." quando a visibilidade é `friends-only`); o
Deadlock dele continua comparando via API comunitária. Lista de amigos
privada (`403 friends_list_private`) mostra a mensagem do servidor na
seção; sem chave, a seção pede para conectar a chave do perfil ativo.

### `op: "resolve"` — link / SteamID64 / vanity → SteamID64

Replica `resolveSteamId` (originalmente parte de `saveSettings`).

Request:

```json
{ "op": "resolve", "input": "https://steamcommunity.com/id/pabim/", "apiKey": "OPCIONAL" }
```

Response `200`:

```json
{ "steamId": "76561199009613828" }
```

Regras:

- `https://steamcommunity.com/profiles/76561199009613828/` → extrai o
  SteamID64 da URL. **Não precisa de chave.**
- `"76561199009613828"` (17 dígitos) → devolve como está. **Não precisa
  de chave.**
- `/id/<vanity>` ou nome vanity puro (sem `/` nem `.`, `@` inicial
  opcional) → chama `ISteamUser/ResolveVanityURL/v1`. **Precisa de chave**
  (body `apiKey`, env `STEAM_API_KEY` ou qualquer chave guardada da conta);
  sem ela, erro `400 missing_api_key` pedindo SteamID64 ou chave.
- Vanity inexistente → `404 vanity_not_found`.

---

## `GET /api/deadlock`

Sem chave. API pública da comunidade (`api.deadlock-api.com`, sem relação
com a Valve). Cobertura = partidas **registradas** por aquele serviço —
pode não cobrir todas as horas jogadas na Steam; a UI deve manter o rótulo
"API comunitária" como o original fazia.

### Operações

Código em `server/deadlock/`; formatos das respostas novas em
`shared/deadlock.ts`. Todas exigem sessão. O cache fica no Redis, é lido só
depois do login e devolve a última cópia boa se a API de origem falhar.

| `op` | Parâmetros | Cache | O que devolve |
| --- | --- | --- | --- |
| `stats` | `steamId` | 1 h | totais do modo normal, itens, patronos |
| `player` | `steamId` | 15 min | todas as partidas, rank em cada uma, distribuição de ranks |
| `social` | `steamId` | 12 h | quem mais joga com e contra |
| `match` | `steamId`, `matchId` | 7 dias | linha do tempo de uma partida |
| `news` | — | sim | patches e notícias, só texto |
| `map` | — | 24 h | posições, tempos e almas do mapa, e rotas de farm calculadas (`server/deadlock/farm.ts`) |
| `pulse` | — | 30 min | jogadores agora, partidas por dia, picos guardados |
| `trends` | — | 12 h | vitórias e escolha por herói, por semana |
| `rank-heroes` | `tier` (0 = todos) | 12 h | partidas e vitórias de cada herói só nesse rank, em 30 dias |
| `benchmark` | `heroId`, `tier` | 24 h | percentis de **partidas** (não de jogadores) em 30 dias |
| `builds` | `heroId`, `mode`, `duration`, `period`, `tier` | 24 h | as 80 builds mais jogadas do herói, com autor, médias e os itens que as separam |
| `build-stats` | `heroId`, `buildId`, `mode`, `duration`, `period`, `tier` | 24 h | compras, habilidades, confrontos, duração e curva de almas de uma build |
| `hero-*`, `build-detail`, `sounds` | ver abaixo | sim | glossário, builds e sons |

`hero-roster`, `hero-meta`, `hero-counters`, `hero-synergy`,
`hero-max-first` e `hero-vs-items` aceitam `period` (`temporada`, `30d`,
`patch`) e `tier` (rank mínimo: `0`, `7`, `9`, `10`, `11`); outro valor →
`400 invalid_window`.

### `op=stats` — stats do Deadlock

Replica `getDeadlockStats` **inteiro** (mesma agregação, mesmos nomes de
campo do `deadlockResponse` zod original).

```
GET /api/deadlock?op=stats&steamId=76561199009613828
GET /api/deadlock?op=stats&accountId=1049348100
```

`accountId = SteamID64 − 76561197960265728` (ex.: Pabim
`76561199009613828 → 1049348100`). Aceita `steamId` **ou** `accountId`
(`accountId` vence se ambos vierem).

Response `200`:

```json
{
  "available": true,
  "error": null,
  "matches": 173,
  "wins": 86,
  "winRate": 0.497,
  "kills": 1200,
  "deaths": 800,
  "assists": 950,
  "kda": 2.69,
  "heroes": [
    {
      "heroId": 69,
      "name": "The Doorman",
      "matches": 62,
      "wins": 31,
      "winRate": 0.5,
      "kda": 3.1,
      "lastPlayed": 1766000000,
      "iconUrl": "https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/....png",
      "cardUrl": "https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/....png"
    }
  ],
  "items": [
    { "itemId": 123, "name": "Quicksilver Reload", "slotType": "spirit", "tier": 3, "matches": 132, "iconUrl": "https://assets-bucket.deadlock-api.com/....png" }
  ],
  "itemsMatchesCovered": 173,
  "heroItems": [
    { "heroId": 69, "items": [ { "itemId": 123, "matches": 55 } ] }
  ],
  "patrons": {
    "hiddenKing": { "matches": 82, "wins": 39 },
    "archmother": { "matches": 77, "wins": 40 }
  },
  "recentForm": { "matches": 10, "wins": 4, "results": [true, false, false, true, false, false, false, true, false, false] },
  "bestMatches": [
    {
      "heroId": 69, "matchId": 41234567, "startTime": "2026-12-05 23:46:10",
      "durationS": 2345, "won": true, "team": "Team0",
      "kills": 19, "deaths": 5, "assists": 15, "kda": 6.8,
      "netWorth": 76207, "lastHits": 210, "denies": 12, "playerLevel": 18,
      "playerDamage": 45000, "damageTaken": 22000, "healing": 3000,
      "creepKills": 180, "creepDamage": 40000, "bossDamage": 5000,
      "neutralKills": 25, "bulletKills": 12, "abilityKills": 5,
      "meleeKills": 2, "headshotKills": 3
    }
  ],
  "heroMatches": [
    { "heroId": 69, "matches": [ { "...mesmo shape de DeadlockMatch..." } ] }
  ],
  "updatedAt": "2026-12-21T12:00:00.000Z"
}
```

Semântica (copiada do original — não reinterpretar):

- `heroes`: **todos** os heróis com partidas registradas (mais jogados
  primeiro, teto de 40). `winRate` = `wins / matches` (0–1, não %).
  `kda` = `(kills + assists) / max(deaths, 1)`. `lastPlayed` = epoch
  segundos do `hero-stats` (ou `null`).
- `iconUrl` = `images.icon_image_small`; `cardUrl` =
  `images.icon_hero_card` do asset do herói (`/v1/assets/heroes/{id}`) —
  URLs diretas do CDN da API comunitária.
- `items`: top 3 itens de loja (**só `type: "upgrade"`** — habilidades
  misturadas na lista de compras são descartadas via `/v1/assets/items/{id}`),
  contados por partida em que foram comprados (vendeu depois, conta do
  mesmo jeito), sobre **todo** o histórico. `itemsMatchesCovered` = nº de
  partidas registradas cobertas pela contagem.
- `patrons`: vitórias por patrono sobre todo o histórico — `hiddenKing`
  = Team0 / Âmbar, `archmother` = Team1 / Safira. Só contam partidas com
  lado (`team`) e vencedor (`winning_team`) conhecidos.
- `recentForm`: últimas 10 partidas com resultado conhecido
  (mais recentes primeiro na caminhada, devolvidas em `results` do mais
  antigo para o mais recente: `true` = vitória). `matches` pode ser < 10
  para jogadores novos.
- `bestMatches`: uma por herói — a de **mais kills** (desempate: KDA,
  depois net worth), calculada sobre a caminhada completa.
- `heroMatches`: todas as partidas registradas agrupadas por herói
  (mais recentes primeiro), teto de 200 por herói / 1500 no total.
  `won: null` quando o vencedor é desconhecido; `startTime` é a string
  crua da API (`"2026-10-20 23:46:10"`).
- `heroItems`: contagem de itens de loja por herói (todos,
  `itemId` + `matches`, mais o total de partidas do herói na caminhada), da mesma caminhada do histórico — usada
  pelo cliente para mostrar o % de escolha do próprio jogador nos itens
  do meta de cada herói. Habilidades ficam de fora.
- Paginação: o endpoint de metadados não tem offset; histórias acima de
  1000 partidas são percorridas com cursor inclusivo `max_match_id`
  (último id − 1). Se a paginação falhar, `items`/`patrons`/`recentForm`/
  `bestMatches`/`heroMatches` voltam vazios em vez de um histórico
  parcial rotulado como "all time" (o resto dos stats continua valendo).
- Sem partidas registradas: `available: false`, `error` com a mensagem
  original (`"A API comunitária do Deadlock ainda não tem partidas registradas pra esse perfil."`),
  demais campos zerados e `updatedAt: null` — HTTP 200.
- `partial: true`: os totais carregaram, mas o histórico não. Os campos
  do histórico vêm vazios e `error` explica.
- Só modo normal (`game_mode=normal`), nos totais e no histórico.
- Cache (todas as ops de `/api/deadlock`): Redis, em
  `server/responseCache.ts`, lido só depois do login — 6h em `stats`, 24h
  nas demais. Só resposta completa é gravada; se a atualização falhar, a
  última cópia completa (até 7 dias) é servida com `error` preenchido. O
  HTTP é sempre `private, no-store`: a CDN da Vercel ignora o cookie, então
  `s-maxage` aqui entregaria os dados a quem não fez login.

### `op=hero-meta` — builds e itens do meta por herói

Agrega, no servidor, os endpoints de analytics da API comunitária
(verificados contra o OpenAPI da API em 2026-12-21):

```
GET /api/deadlock?op=hero-meta&heroId=69
```

Response `200`:

```json
{
  "heroId": 69,
  "heroName": "The Doorman",
  "available": true,
  "error": null,
  "builds": [
    { "buildId": 610355, "name": "Joechuck's DOOR MAXING: Fire and Ice Man", "matches": 141392, "wins": 63423, "winRate": 0.449, "players": 29483 }
  ],
  "items": [
    { "itemId": 7409189, "name": "Improved Spirit", "slotType": "spirit", "tier": 2, "iconUrl": "https://assets-bucket.deadlock-api.com/....png", "matches": 1035781, "wins": 482639, "winRate": 0.466, "pickRate": 0.45, "avgBuyTimeS": 936.6, "sellRate": 0.87, "avgSellTimeS": 1335.7, "avgBuyTimeRelative": 0.23 }
  ],
  "heroMatchesTotal": 2300000,
  "abilityOrders": [
    { "abilities": [ { "itemId": 103496908, "name": "Call Bell", "iconUrl": "https://assets-bucket.deadlock-api.com/....png" } ], "matches": 35187, "wins": 16726, "winRate": 0.475, "players": 11451, "avgUpgradeTimesS": [12.1, 63.3, 107.4], "kills": 210159, "deaths": 277300, "assists": 728071 }
  ],
  "windowStart": "2026-11-05T20:00:00.000Z",
  "updatedAt": "2026-12-21T14:00:00.000Z"
}
```

Semântica:

- Fontes (todas com `min_unix_timestamp=1793908800`, o início da
  Ranked Beta Season 2, 05/11/2026 — **corrigido em 22/12/2026**: o valor
  antigo, `1795219200` (21/11/2026), não era o início da temporada, e
  sim o default "30 dias atrás" congelado em 21/12/2026; a temporada
  vai até 11/03/2027 — verificado ao vivo em
  `/v1/assets/ranked-seasons`. A troca inclui os primeiros 16 dias da
  temporada nos números do meta, então win rates, pick % e builds
  mudam um pouco em relação ao deploy anterior): `item-stats`
  (`hero_id` + `bucket=hero`, `min_matches=500`), `hero-build-stats`
  (`hero_ids`, `min_matches=500`), `ability-order-stats` (`hero_id`,
  `min_matches=500`) e `hero-stats` (denominador). Nomes de builds
  resolvidos em `/v1/builds/{hero_id}/{build_id}` (fallback `Build #id`
  quando a build sumiu); nomes/ícones de itens e habilidades em
  `/v1/assets/items/{id}` (só `type: "upgrade"` entra em `items`).
- `builds`: top 5 por nº de partidas. `items`: top 15 por nº de
  partidas compradas. `abilityOrders`: top 2 por nº de partidas
  (sequência completa de upgrades, ≥ 3 passos resolvidos).
- `pickRate` = partidas em que o item foi comprado ÷ `heroMatchesTotal`
  (partidas de jogadores com o herói na mesma janela). `winRate` =
  `wins / (wins + losses)`. `avgBuyTimeS` = tempo médio de compra em
  segundos (ou `null`). Campos novos (22/12/2026): `sellRate` =
  compras vendidas depois ÷ compras (0–1, ou `null`),
  `avgSellTimeS` = tempo médio até a venda (ou `null`),
  `avgBuyTimeRelative` = tempo médio de compra como fração da duração
  da partida (0–1, ou `null`); nas ordens, `avgUpgradeTimesS` =
  tempo médio de jogo (s) de cada upgrade da sequência e
  `kills`/`deaths`/`assists` = totais da ordem.
- `windowStart` = `"2026-11-05T20:00:00.000Z"` (início da Season 2).
- Sem dados do meta para o herói: `available: false` + `error`, HTTP 200.
- Cache: Redis, 24h (analytics atualizam diariamente; ver `op=stats`);
  o cliente ainda guarda por herói em localStorage
  (`monitor-steam:hero-meta:<heroId>`).

### `op=build-detail` — itens de uma build da comunidade

Detalhe de uma build da lista do `hero-meta`: o ID, o nome, a
descrição do autor e os itens agrupados nas fases da build, na ordem
de compra. Fonte: `/v1/builds/{hero_id}/{build_id}` da API comunitária
(verificado ao vivo em 2026-12-21); nomes/ícones/tiers resolvidos em
`/v1/assets/items/{id}`.

```
GET /api/deadlock?op=build-detail&heroId=69&buildId=610355
```

Response `200`:

```json
{
  "heroId": 69,
  "buildId": 610355,
  "name": "Joechuck's DOOR MAXING: Fire and Ice Man",
  "description": "Door people to walker and spawn, ...",
  "available": true,
  "error": null,
  "categories": [
    { "name": "Início de jogo", "description": "Battlevest Most lanes",
      "items": [
        { "itemId": 3862866912, "name": "Restorative Shot", "slotType": "weapon", "tier": 1, "iconUrl": "https://assets-bucket.deadlock-api.com/....png", "kind": "upgrade" }
      ] }
  ]
}
```

Semântica:

- `categories`: só as fases com itens (categorias vazias são
  descartadas); cada fase traz os itens na ordem em que o autor os
  listou. O nome da fase é o do autor, exceto as chaves do próprio jogo
  (`#Citadel_HeroBuilds_EarlyGame` → "Início de jogo",
  `#Citadel_HeroBuilds_MidGame` → "Meio de jogo",
  `#Citadel_HeroBuilds_LateGame` → "Fim de jogo").
- `kind` é `"upgrade"` para itens de loja; qualquer outro valor é uma
  habilidade do herói. Itens sem asset resolvido são omitidos.
- Build apagada ou sem itens: `available: false` + `error`, HTTP 200.
- Cache: Redis, 24h (ver `op=stats`; builds mudam raramente); o cliente guarda por herói+build em
  localStorage (`monitor-steam:build-detail:<heroId>:<buildId>`).
- Não há API para favoritar uma build dentro do Deadlock: o cliente
  mostra o ID com botão de copiar e a instrução de pesquisar o ID no
  navegador de builds do herói dentro do jogo.

### `op=hero-roster` / `op=hero-profile` / `op=hero-counters` / `op=hero-synergy` / `op=hero-max-first` / `op=hero-vs-items` — glossário por herói (aba "Deadlock")

Os seis ops da aba "Deadlock" (entregue em 22/12/2026). Todos usam a
janela da Season 2 (`min_unix_timestamp=1793908800`, 05/11/2026) e
nenhum precisa de chave da Steam. Cache: Redis, 24h (ver `op=stats`);
o cliente guarda por herói (roster global) em localStorage
(`monitor-steam:hero-roster`, `monitor-steam:hero-profile:<heroId>`,
`monitor-steam:hero-counters:<heroId>`,
`monitor-steam:hero-synergy:<heroId>`,
`monitor-steam:hero-max-first:<heroId>`,
`monitor-steam:hero-vs-items:<heroId>:<enemyId>`).

```
GET /api/deadlock?op=hero-roster
GET /api/deadlock?op=hero-profile&heroId=69
GET /api/deadlock?op=hero-counters&heroId=69
GET /api/deadlock?op=hero-synergy&heroId=69
GET /api/deadlock?op=hero-max-first&heroId=69
GET /api/deadlock?op=hero-vs-items&heroId=69&enemyId=76
```

- `hero-roster` — os 44 heróis jogáveis (`player_selectable`), com
  papel (`heroType`: mystic/brawler/assassin/marksman/healer),
  dificuldade (`complexity` 1–4), tags, arma (`gunTag`), arte e, da
  janela: `matches`, `wins`, `winRate`, `pickRate` (= `matches /
  bucket_matches_since_first_day × 12`), `kda`, médias por partida
  (`avgKills`/`avgDeaths`/`avgAssists`), `accuracy` e `banRate` (de
  `hero-ban-stats`; `null` quando sem dados de ban). Fontes:
  `hero-stats` + `hero-ban-stats` + `assets/heroes` (1 chamada cada).
  `totalMatches` = soma das partidas dos 44 heróis na janela.
- `hero-profile` — identidade do herói: `complexity`, `heroType`,
  `tags`, `gunTag`, `gender`, `colorHex`, `lore` (texto puro em
  pt-BR; o texto original se a tradução faltar), arte,
  stats base (`startingStats`: vida, velocidade, sprint, stamina,
  dano corpo a corpo, regen) e ganho por nível (`levelUp`), e as 4
  habilidades em ordem (`abilities`: nome, ícone, `startTrained`,
  `description` + `tier2`/`tier3`, `properties` filtradas para
  cooldown/duração/alcance/cargas — valores 0 omitidos, cargas só
  quando > 1). Fontes: `assets/heroes/{id}` (e com
  `?language=brazilian`, só para `lore`) + `assets/items/by-hero-id/{id}`. **As descrições vêm com HTML/SVG
  inline da API e são sanitizadas para texto puro no servidor** —
  o cliente nunca renderiza HTML delas.
- `hero-counters` — 5 piores (`worst`, menor win rate) e 5 melhores
  (`best`) confrontos do herói, cada um com `enemyHeroId`, `winRate`,
  `matches`, `kda` e `enemyKda` no confronto e `soulDiffPerMatch`
  (diferença média de patrimônio por partida). Fonte:
  `hero-counter-stats` (matriz 44×43, 1 chamada — o endpoint ignora
  `hero_id`, o filtro é no proxy; só entram confrontos com ≥ 1000
  partidas). Nomes/ícones dos inimigos **não** vêm aqui: o cliente
  resolve pelo roster já carregado.
- `hero-synergy` — top 5 duplas do mesmo time (`topDuos`:
  `otherHeroId`, `winRate`, `matches`). Fonte: `hero-synergy-stats`
  (946 pares, 1 chamada, filtro no proxy, ≥ 1000 partidas).
- `hero-max-first` — qual habilidade os jogadores maxam primeiro
  (`first`: `abilityId`, nome, ícone, `matches`, `winRate`, `players`,
  ordenado por partidas) + `unmaxed` (partidas sem nenhuma habilidade
  maxada primeiro). Fonte: `ability-max-first-stats?hero_id=X`
  (433 bytes); nomes via `assets/items/by-hero-id/{id}`.
- `hero-vs-items` — top 8 itens comprados com o herói nas partidas
  contra um inimigo específico (`items`: nome, categoria, tier, ícone,
  `matches`, `winRate`, `avgBuyTimeS`). Fonte: `item-stats` com
  `enemy_hero_ids=Y` (+ `same_lane_filter` não usado na v1). Sem
  `pickRate`: o denominador (partidas do herói contra esse inimigo)
  não vem nesse endpoint — a UI mostra partidas + win rate.
- 429 do upstream: o proxy tenta 1 retry após o `Retry-After` (1s)
  antes de falhar; o cliente cai para o cache local.
- Sem dados: `available: false` + `error`, HTTP 200. `enemyId` igual
  a `heroId` em `hero-vs-items` → `400 invalid_hero_id`.

### `op=sounds` — falas do card animado de partida

Replica `getMatchCardSounds`. Retorna URLs diretas do CDN de sons
(`assets-bucket.deadlock-api.com`, `Access-Control-Allow-Origin: *`) —
**não** há download nem proxy de áudio.

```
GET /api/deadlock?op=sounds&matchId=41234567&heroId=69&team=Team0&variant=0
```

| Parâmetro | Obrigatório | Descrição |
| --- | --- | --- |
| `heroId` | sim | id do herói (1–100000) |
| `matchId` | sim | id da partida (≥ 0) — define a variante deterministicamente |
| `team` | não | `"Team0"` (Hidden King) ou `"Team1"` (Archmother); outro valor/nulo → Hidden King |
| `variant` | não | offset de "trocar fala", 0–20 (padrão 0) |

Response `200` — nomes de campo **idênticos** ao
`matchCardSoundsResponse` zod original, mais os aliases `patronUrl` /
`heroUrl`:

```json
{
  "heroName": "The Doorman",
  "heroLineUrl": "https://assets-bucket.deadlock-api.com/assets-api-res/sounds/vo/doorman/doorman_select_03.mp3",
  "heroLineVariant": 3,
  "patronName": "Hidden King",
  "patronLineUrl": "https://assets-bucket.deadlock-api.com/assets-api-res/sounds/vo/announcer/male_patron/patron_male_praise_doorman.mp3",
  "themeUrl": "https://assets-bucket.deadlock-api.com/assets-api-res/sounds/music/music_title_155bpm.mp3",
  "error": null,
  "patronUrl": "https://assets-bucket.deadlock-api.com/assets-api-res/sounds/vo/announcer/male_patron/patron_male_praise_doorman.mp3",
  "heroUrl": "https://assets-bucket.deadlock-api.com/assets-api-res/sounds/vo/doorman/doorman_select_03.mp3"
}
```

Semântica:

- **Ordem de reprodução (cliente): patrono primeiro, depois o herói.**
  `patronLineUrl` = fala do patrono elogiando o herói pelo nome;
  `heroLineUrl` = fala de seleção do herói ("fala principal").
- `codename` vem de `class_name` do asset do herói (`hero_doorman` →
  `doorman`). Padrões (verificados contra o índice de sons):
  - herói: `vo/<codename>/<codename>_select_NN.mp3`, NN 01–10;
  - patrono: `vo/announcer/<male|female>_patron/patron_<male|female>_praise_<codename>.mp3`
    (male = Hidden King / Team0; female = Archmother / Team1).
  - Exceções, na ordem de tentativa: Sinclair usa
    `magician_henry_select_NN` primeiro; alguns heróis têm variantes
    `_alt_01`–`_alt_05` e `..._henry_select_NN_a`.
- Variante determinística: `start = (((matchId % 10) + variant) % 10 + 10) % 10`;
  tenta-se `start, start+1, …` (10 passos); variantes ausentes caem para
  a próxima — todo herói termina com uma fala. `heroLineVariant` é o NN
  (1–10) efetivamente escolhido, ou `null`.
- `themeUrl` é sempre o tema-título
  `music/music_title_155bpm.mp3` (170s) — cama de fundo do card, com ducking
  sob as falas no cliente (ganho 0.16 sob as falas, 0.42 entre elas, fade
  in/out), como no original.
- Falha parcial: se nenhuma fala existir, `heroLineUrl`/`patronLineUrl`
  são `null` e `error` traz `"Não consegui baixar as falas desse herói agora."`
  (o card toca em silêncio). Se o `codename` for inválido:
  `error: "Não achei as falas desse herói na API comunitária."`,
  `themeUrl` continua preenchido.
- Cache: Redis, 24h (ver `op=stats`), só com as duas falas encontradas.

---

## `POST /api/auth` — login com aprovação do administrador

Desde 23/12/2026 o app inteiro fica atrás do login (decisão completa em
`docs/AUTH-ARCHITECTURE.md`). Armazenamento: Redis Upstash via Marketplace
da Vercel (variáveis `KV_REST_API_URL` / `KV_REST_API_TOKEN`); sem ele,
**qualquer op responde `503 auth_not_configured`** e ninguém entra.
Senhas com scrypt no servidor (nunca em texto claro, nunca no cliente);
sessões por token opaco em cookie `HttpOnly; Secure; SameSite=Lax` com
TTL de 30 dias. Sem JWT, sem `AUTH_SECRET`. A chave da Steam pode ser
guardada na conta (`save-steam-key`, criptografada com AES-256-GCM, ver
`server/steamKeys.ts`) — `sync-profiles` continua guardando só
`{id, name, steamId}` e descartando qualquer `apiKey` no request.

`Content-Type: application/json`. Corpo: `{ "op": "...", ... }`. Mesmo
envelope de erro dos outros endpoints. Método ≠ POST → `405
method_not_allowed`; corpo não-JSON → `400 invalid_body`.

| `op` | Acesso | Request | Response |
| --- | --- | --- | --- |
| `register` | público (rate limit 5/h por IP) | `{ name, email, password, steamId? }` | `201 { user }` — a primeira conta vira `admin` aprovada; as demais nascem `pending`. **Cadastro NÃO loga sozinho.** E-mail duplicado → `409 email_taken`; validação → `400 invalid_name` / `invalid_email` / `invalid_password` / `invalid_steamid` |
| `login` | público (rate limit 10/15min por IP, 5/15min por e-mail+IP, 100/15min por e-mail) | `{ email, password }` | `200 { user }` + `Set-Cookie: ms_session=…`. E-mail inexistente ou senha errada → `401 invalid_credentials` (a mesma nos dois casos); pendente → `403 account_pending`; rejeitada → `403 account_rejected` |
| `logout` | com sessão | `{}` | `200 { ok: true }` + cookie limpo; sem sessão → `401 not_authenticated` (limpa o cookie mesmo assim) |
| `me` | com sessão aprovada | `{}` | `200 { user, profiles, activeId }` — perfis sincronizados do servidor (vazio/`null` sem sync prévio); cada perfil traz `hasStoredKey: boolean` (true quando a conta tem uma chave guardada para ele — o valor nunca volta) |
| `sync-profiles` | com sessão aprovada | `{ profiles: [{ id, name, steamId }], activeId }` | `200 { profiles, activeId }` — até 20 perfis, ids únicos, `activeId` um dos ids ou `null`; qualquer `apiKey` no request é descartada; fora das regras → `400 invalid_profiles`; remover um perfil da lista apaga a chave guardada dele |
| `save-steam-key` | com sessão aprovada | `{ steamId, apiKey }` | `200 { ok: true, steamId, hasStoredKey: true }` — verifica a chave com a Steam (GetPlayerSummaries) antes de guardar; formato inválido ou chave recusada → `400 invalid_api_key` (nada é guardado); Steam sem responder → `502 steam_unavailable`; sem `STEAM_KEY_ENCRYPTION_SECRET` → `503 key_storage_not_configured` |
| `delete-steam-key` | com sessão aprovada | `{ steamId }` | `200 { ok: true, steamId, hasStoredKey: false }` — remove a chave guardada do perfil (idempotente; a cópia do navegador, se houver, continua) |
| `list-users` | só admin | `{}` | `200 { users: [{ ...PublicUser, profiles, profilesUpdatedAt }] }` — ordenado por `createdAt` crescente |
| `approve` / `reject` | só admin | `{ userId }` | `200 { user }` — aprovar é idempotente; rejeitar não apaga (a conta fica `rejected` e pode ser aprovada depois); admin não pode rejeitar a si mesmo → `400 cannot_reject_self`; inexistente → `404 user_not_found` |
| `set-role` | só admin | `{ userId, role: "admin" \| "user" }` | `200 { user }` — papel inválido → `400 invalid_role`; rebaixar o único admin aprovado → `400 last_admin` |
| `create-reset` | só admin | `{ userId }` | `200 { token }` — vale 1 h; o banco guarda só o hash. O link é `/redefinir#<token>` |
| `reset-password` | público (rate limit 10/15min por IP) | `{ token, password }` | `200 { ok: true }` — uso único; encerra as sessões abertas da conta. Usado ou vencido → `400 invalid_reset` |
| `alerts-get` / `alerts-save` / `alerts-remove` | com sessão | `{ webhook?, news, rank, weekly }` | `200 { configured, news, rank, weekly }` — só webhook do Discord; a URL nunca volta |
| `goals-get` / `goals-save` | com sessão | `{ steamId, goals?: [{ metric, target, heroId }] }` | `200 { goals }` — até 8 metas por perfil; formato errado → `400 invalid_goals` |

Erros próprios do auth (além dos da tabela geral): `401
not_authenticated` (sem cookie ou sessão expirada), `403
account_pending` / `account_rejected`, `403 forbidden` (não-admin em
op de admin), `429 too_many_attempts`, `503 auth_not_configured`.

**Portão nas APIs existentes:** `POST /api/steam` e `GET /api/deadlock`
exigem sessão válida e conta aprovada (`requireSession()` no topo de
cada handler, antes de qualquer `op`) — sem cookie → `401
not_authenticated`; conta pendente/rejeitada → `403`; sem o Redis →
`503 auth_not_configured`. Consequência: verificações ao vivo por `curl`
nesses endpoints precisam de um cookie de sessão (login no navegador →
copiar o cookie). `POST /api/auth` é a única API pública.

**Cliente:** `client/src/auth.ts` (`authMe`, `authLogin`,
`authRegister`, `authLogout`, `authSyncProfiles`, `authSaveSteamKey`,
`authDeleteSteamKey`, `authListUsers`,
`authApprove`, `authReject`, `authSetRole`, `parseSteamIdInput`) e
`client/src/AuthViews.tsx` (telas de login/cadastro/aguardando +
painel do admin). O `App.tsx` faz o boot por `me`, o merge dos perfis
locais com os do servidor por `steamId` (nome do servidor vence,
`apiKey` local é mantida, `hasStoredKey` vem do servidor) e o sync a cada mudança de perfil
(falha aberta, com aviso discreto). Quando o usuário cola uma chave no
app, ela é guardada na conta também (`authSaveSteamKey`) e passa a valer
em qualquer aparelho; o indicador "com chave" na lista de perfis reflete
a chave local ou a guardada, e dá para esquecer a guardada por perfil.
O glossário de Deadlock saiu da
tela de chave da Steam e vive só dentro do app logado (aba Deadlock).
Senha esquecida: o admin gera um link de uso único no painel.

## `GET /api/cron` — coleta diária

Chamada pela Vercel às 22h de Brasília com `Authorization: Bearer
CRON_SECRET` (sem a variável, responde sempre `401`). Grava o pico de
jogadores do Deadlock, as horas dos perfis das contas aprovadas (com
`STEAM_API_KEY` ou a chave guardada na conta) e envia os avisos do Discord. O resumo
semanal cobre de segunda a domingo, em Brasília, e sai na primeira coleta depois que a
semana acaba; se falhar, tenta na noite seguinte. Rodar duas vezes no dia não duplica nada.

## `client/src/api.ts` — o que o agente do cliente precisa saber

Funções (mesmos nomes do cliente antigo):

| Função | Endpoint | Notas |
| --- | --- | --- |
| `getDashboard({ steamId, apiKey? })` | `POST /api/steam` `op: "dashboard"` | leitura ao vivo |
| `refreshSteam({ steamId, apiKey? })` | idem | **alias** de `getDashboard` — não há cache no servidor, então todo dashboard já é um refresh |
| `getDeadlockStats({ steamId })` | `GET /api/deadlock?op=stats` | sem chave |
| `getHeroMeta({ heroId })` | `GET /api/deadlock?op=hero-meta` | sem chave |
| `getBuildDetail({ heroId, buildId })` | `GET /api/deadlock?op=build-detail` | sem chave |
| `getHeroRoster()` | `GET /api/deadlock?op=hero-roster` | sem chave — glossário |
| `getHeroProfile({ heroId })` | `GET /api/deadlock?op=hero-profile` | sem chave — glossário |
| `getHeroCounters({ heroId })` | `GET /api/deadlock?op=hero-counters` | sem chave — glossário |
| `getHeroSynergy({ heroId })` | `GET /api/deadlock?op=hero-synergy` | sem chave — glossário |
| `getHeroMaxFirst({ heroId })` | `GET /api/deadlock?op=hero-max-first` | sem chave — glossário |
| `getHeroVsItems({ heroId, enemyHeroId })` | `GET /api/deadlock?op=hero-vs-items` | sem chave — glossário |
| `getMatchCardSounds({ steamId?, matchId, heroId, team, variant? })` | `GET /api/deadlock?op=sounds` | `steamId` é aceito por compatibilidade de assinatura e **não é enviado** |
| `getAchievements({ steamId, appid, apiKey? })` | `POST /api/steam` `op: "achievements"` | mesclar `unlocked`/`total` no jogo |
| `getAchievementsHub({ steamId, appids, apiKey? })` | `POST /api/steam` `op: "achievements-hub"` | hub "Caça-conquistas": dados completos de conquistas de até 20 jogos; cliente guarda em `localStorage` (ver abaixo) |
| `getFriends({ steamId, apiKey? })` | `POST /api/steam` `op: "friends"` | lista de amigos para o seletor da aba Comparar (Frente 2, 23/12/2026) |
| `resolveProfile({ input, apiKey? })` | `POST /api/steam` `op: "resolve"` | link / SteamID64 / vanity |

Também exportados: tipos `DashboardResponse` (= `Dashboard`), `Game`,
`Profile`, `DeadlockStats`, `DeadlockHero`, `DeadlockItem`,
`DeadlockMatch`, `MatchCardSounds`, `AchievementsResponse`,
`SteamFriend`, `FriendsResponse`, `ResolveResponse`, `ApiError` (com `status` e `code`), `setApiBase(url)`,
`steamArtFallbacks(appid)`, `steamIdToAccountId(steamId)`,
`recordDailySnapshot(dashboard)` / `loadDailySnapshots()` (ver seção
`snapshots`/`daily` acima) e a constante `DAILY_SNAPSHOTS_KEY`.

Erros HTTP viram `ApiError` com a mensagem do servidor — o cliente pode
mostrar `error.message` direto (já está em pt-BR). `ApiError.code ===
"invalid_api_key"` → mostrar "chave inválida" e abrir as configurações.

## Deploy (Vercel)

- `vercel.json` define rotas do SPA, cabeçalhos de segurança, o cron e `maxDuration`
  (o `op=stats` do Deadlock pode percorrer milhares de partidas; o padrão
  de 15s do plano Hobby seria curto demais). O resto é o padrão da Vercel
  (ela compila o TypeScript de `api/` sozinha — **não há `dependencies` de
  runtime no `package.json`**; `typescript` e `@types/node` são só
  `devDependencies` para `npm run typecheck`).
- Variável de ambiente (opcional, mas recomendada): `STEAM_API_KEY` — a
  chave do servidor. Sem ela, cada chamada precisa de `apiKey` no corpo ou de uma chave
  guardada na conta.
- `CRON_SECRET`: obrigatória para o cron diário. Sem segredo em código.

## Diferenças para o app original (resumo)

| Original (space) | Standalone (Vercel) |
| --- | --- |
| Arte em blobs (`capsuleBlobKey`/`heroBlobKey`/`avatarBlobKey`) | URLs diretas do Steam CDN (`capsuleUrl`/`heroUrl`/`avatarUrl`) — mesmos nomes de campo da **resposta** |
| Arte de herói/item Deadlock em blobs | URLs diretas (`iconUrl`/`cardUrl`) |
| Sons baixados para blobs | URLs diretas do CDN de sons (`heroLineUrl`/`patronLineUrl`/`themeUrl` + aliases `heroUrl`/`patronUrl`) |
| `snapshots` do banco (180 dias) | Redis, um por dia (730 dias), somado ao `localStorage` |
| Cache Deadlock 6h no banco | Redis, prazo por operação, lido depois do login |
| Cache dashboard 10 min + refresh diário | sem cache — cada chamada lê ao vivo |
| `saveSettings` / `removeSettings` (persistiam chave) | **não existem** — a chave vive no `localStorage` do cliente e vai por chamada |
| `getDashboard` devolvia dados em cache + status de refresh | devolve dados frescos + `status` "fresco" (mesmo shape) |
| `isPrivate` não existia (biblioteca privada era erro) | `isPrivate: true` + `games: []` no dashboard |
