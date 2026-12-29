# Login com aprovação do administrador — Arquitetura (Frente 1)

Decisão da Frente 1 (23/12/2026) para o pedido do Pablo: o Monitor Steam
(Vercel) ganha página de login; qualquer pessoa cria a conta sozinha,
mas só entra depois que o Pablo aprovar com o usuário administrador — e
ele quer ver os perfis Steam salvos de cada amigo. O app inteiro fica
atrás do login, inclusive o glossário de Deadlock (que hoje funciona sem
chave da Steam).

> **Status:** decisão + código compartilhado prontos. Falta a Frente 2
> implementar `api/auth.ts`, o portão de login no cliente e o painel do
> admin (seção "O que a Frente 2 precisa construir", no fim).
> **Nada foi provisionado ainda** — o banco precisa de 1 ação do Pablo
> no painel da Vercel (seção "Passo manual do Pablo"). Sem ele, o login
> responde `503 auth_not_configured` e o app não abre para ninguém.

---

## 1. Decisão

**Armazenamento: Upstash Redis, instalado pelo Vercel Marketplace,**
**acessado pela REST API do Upstash com `fetch` puro — zero novas**
**dependências de runtime.**

- O antigo produto "Vercel KV" foi descontinuado em dezembro/2024 e
  migrado para o Upstash Redis. Projetos novos instalam o Redis pelo
  Marketplace (fonte: `vercel.com/docs/storage/vercel-kv/limits`,
  lida em 23/12/2026 — a página hoje se chama "Redis on Vercel" e diz
  exatamente isso).
- A integração do Marketplace cria o banco e injeta sozinha as
  variáveis de ambiente no projeto `monitor-steam`:
  `KV_REST_API_URL`, `KV_REST_API_TOKEN` (nomes que o Marketplace usa;
  fonte: `upstash.com/docs/redis/howto/vercelintegration`), mais
  `KV_URL`, `REDIS_URL` e `KV_REST_API_READ_ONLY_TOKEN`.
- O código aceita também `UPSTASH_REDIS_REST_URL` /
  `UPSTASH_REDIS_REST_TOKEN` (nomes do Upstash direto) como fallback —
  ver `server/kv.ts` (`kvConfig()`).
- O acesso é por HTTPS (`POST <url>` com o comando em JSON, `Bearer`
  token), sem SDK e sem TCP — o único jeito que funciona bem em
  Serverless Functions, e o mesmo estilo do resto de `api/` (que já
  usa só `fetch` nativo, sem dependências de runtime).

**Por que Redis é a primitiva certa aqui:** contas + sessões + rate
limit precisam de escrita atômica (`SET NX` para reservar e-mail e
para o primeiro admin, `INCR` para o rate limit) e de expiração
automática (sessões somem sozinhas por TTL). É exatamente o que o
Redis faz; um banco relacional seria canhão para matar mosquito e um
object store não tem nem atomicidade nem TTL.

### 1.1 Custo (plano gratuito) e orçamento de comandos

- Plano gratuito do Upstash: **10.000 comandos/dia, 256 MB** (fontes
  divergem num detalhe — há menções a 3 mil/dia e a 500 mil/mês para
  o mesmo plano gratuito; o número seguro para planejar é 10 mil/dia,
  e mesmo o piso mais conservador, 3 mil/dia, sobra).
- Uso esperado (estimativa da Frente 1, contando os comandos da
  seção 4): login ≈ 6 comandos, `me` ≈ 2, sincronizar perfis ≈ 2,
  listar usuários ≈ 2, cadastro ≈ 6. Com 10 amigos entrando todo dia
  e o Pablo abrindo o painel algumas vezes: **menos de 200
  comandos/dia — 15× a 50× abaixo de qualquer piso do plano
  gratuito**. Armazenamento: cada conta tem ~1 KB; 100 contas = 100 KB.
- Sem cartão de crédito para o plano gratuito.

### 1.2 O que NÃO foi escolhido (e por quê)

| Opção | Por que foi descartada |
| --- | --- |
| **Vercel Postgres / Neon** | Também exige criação manual no painel, mas pede driver SQL (`@neondatabase/serverless` ou `pg`), migrations e gestão de conexão em serverless — tudo para guardar dados que são chave-valor puros (conta, sessão, contador). Excesso de peça móvel para ~10 usuários. |
| **Vercel Blob** (única opção provisionável via conector, sem ação do Pablo) | Object store, não banco: **sem escrita atômica** (dois cadastros simultâneos podem se sobrescrever e uma conta sumir), **sem TTL** (sessão expirada precisa de varredura manual), **sem contador atômico** (rate limit com condição de corrida) e **exige o SDK `@vercel/blob`** (nova dependência de runtime). A tentação era zerar o passo manual do Pablo, mas trocar a corretude dos dados de autenticação por isso seria a decisão errada — auth é o lugar onde "funciona quase sempre" não basta. Rejeitado de propósito; **não criar o Blob store**. |
| **Upstash direto (console.upstash.com)** | O mesmo Redis, mas exige criar conta no Upstash, criar o banco lá e colar URL + token à mão nas env vars da Vercel — mais passos manuais que o Marketplace, sem nenhuma vantagem. |
| **Turso / Supabase** | Conta externa, mais passos manuais, mais pesado que o necessário. |
| **Vercel Edge Config** | Feito para configuração lida em edge, não para dados de usuário (limite baixo, escrita só via API de config, sem TTL por chave). |
| **Repo GitHub como "banco"** | Sem atomicidade, sem TTL, token com escrita no repo, rate limit da API do GitHub. Não. |

### 1.3 O que o conector Vercel consegue / não consegue

Verificado em 23/12/2026 com `/opt/hatch/bin/vercel list-tools` (171
ferramentas): **não existe ferramenta para criar KV/Postgres/Redis**
— só `create_storage_stores_blob` (Blob, descartado acima) e
`create_project_env` / `edit_project_env` (variáveis de ambiente).
Instalar a integração do Marketplace exige o OAuth do Pablo no
navegador; nenhum agente consegue fazer isso por ele. Por isso o
passo manual abaixo é inevitável — e é só ele: todo o resto já está
pronto no código.

---

## 2. Passo manual do Pablo (único — ~3 minutos)

> **Se ele não fizer, o login não funciona:** toda chamada a
> `/api/auth` e todo acesso ao app respondem `503
> auth_not_configured` ("o banco de contas ainda não existe") até o
> banco existir e o próximo deploy subir. Nada quebra além disso: o
> site continua no ar, mas ninguém consegue entrar — nem o Pablo.
> É o modo de falha seguro e explícito, escolhido de propósito.

1. Abrir <https://vercel.com/dashboard> e entrar no projeto
   **`monitor-steam`**.
2. Clicar na aba **Storage** (no topo do projeto).
3. Clicar em **Create Database**.
4. Na lista, procurar a seção **Marketplace Database Providers** e
   escolher **Redis** (Upstash — é o Redis; se aparecer "KV", é o
   nome antigo do mesmo produto, pode escolher também).
   - Se não aparecer nada de Redis em Storage: ir em
     **Marketplace** (menu lateral) → buscar **Upstash** →
     **Install** → escolher o projeto `monitor-steam`.
5. No assistente: **Name: `monitor-steam-auth`** · **Region: US East
   (N. Virginia) — `us-east-1`** (é onde as Functions do plano
   gratuito rodam; latência de poucos ms; São Paulo também existe,
   mas seria mais lento a partir da function) · **Plan: Free**.
6. Marcar o projeto **`monitor-steam`** para conectar (Production e
   Preview) e confirmar. A Vercel cria sozinha as variáveis
   `KV_REST_API_URL` e `KV_REST_API_TOKEN` no projeto.
   - Se o assistente pedir para criar uma conta Upstash: criar com
     o mesmo login (plano Free, sem cartão).
7. **Redeploy** (o deploy da Frente 2 já faz isso sozinho — as
   variáveis só valem para deploys novos; se ele criar o banco
   depois do deploy da Frente 2, basta ir em Deployments → último
   deploy → **Redeploy**).
8. Conferência (ele mesmo, 30 segundos): abrir
   `https://monitor-steam.vercel.app` — tem que aparecer a tela de
   login, e não a mensagem de "banco não criado".

**Opcional, mas recomendado — travar quem pode ser o primeiro
admin:** antes do deploy da Frente 2, dizer ao agente qual e-mail o
Pablo vai usar no cadastro, para criar a variável `ADMIN_EMAIL` com
esse e-mail (via conector ou em Settings → Environment Variables).
Sem ela, vale a regra do primeiro cadastro (seção 3.4). Com ela, só
aquele e-mail pode virar o primeiro admin — se um amigo se cadastrar
antes, ele fica pendente e não vira admin. A variável pode ser
criada depois também, mas aí só protege cadastros futuros.

---

## 3. Desenho da autenticação

### 3.1 Esquema dos dados (chaves Redis, prefixo `msauth:`)

| Chave | Tipo | Conteúdo |
| --- | --- | --- |
| `msauth:user:<id>` | string (JSON) | `AuthUser` — ver abaixo |
| `msauth:email:<sha256(email minúsculo)>` | string | `<id>` — índice de unicidade do e-mail |
| `msauth:users` | set | ids de todas as contas (para `list-users`) |
| `msauth:meta:admin-id` | string | id do primeiro admin (reserva atômica via `SET NX`) |
| `msauth:session:<token>` | string (JSON, TTL 30 dias) | `{ userId, createdAt, expiresAt }` |
| `msauth:profiles:<userId>` | string (JSON) | `{ profiles: [{id, name, steamId}], activeId, updatedAt }` |
| `msauth:reset:<sha256(token)>` | string (TTL 1 h) | `<id>` — link de nova senha, uso único |
| `msauth:alerts:<userId>` | string (JSON) | webhook do Discord e avisos ligados |
| `msauth:goals:<userId>` | string (JSON) | metas do Deadlock, por SteamID |
| `msauth:rl:login:ip:<ip>` | contador (TTL 15 min) | tentativas de login por IP |
| `msauth:rl:login:email-ip:<email>:<ip>` | contador (TTL 15 min) | tentativas de login por e-mail naquele IP |
| `msauth:rl:login:email:<email>` | contador (TTL 15 min) | tentativas de login por e-mail, todos os IPs |
| `msauth:rl:register:ip:<ip>` | contador (TTL 1 h) | cadastros por IP |

`AuthUser` (em `server/authlib.ts` — o cliente só recebe `PublicUser`,
que é o mesmo registro **sem** `passwordHash`):

```ts
interface AuthUser {
  id: string;              // crypto.randomUUID() no servidor
  name: string;            // 1–80 caracteres
  email: string;           // normalizado (minúsculo, sem espaços)
  passwordHash: string;    // scrypt — NUNCA sai do servidor
  role: "admin" | "user";
  status: "pending" | "approved" | "rejected";
  steamId: string | null;  // SteamID64 opcional informado no cadastro
  createdAt: string;       // ISO 8601
  approvedAt: string | null;
  approvedBy: string | null; // id do admin que aprovou
  lastLoginAt: string | null;
  sessionsValidAfter?: string; // sessões mais antigas não valem mais
}
```

### 3.2 Senhas — scrypt, sem dependência

- `hashPassword()` / `verifyPassword()` em `server/authlib.ts`, com
  `node:crypto` (nativo — `bcrypt`/`argon2` exigiriam binding nativo,
  ruim em serverless; `scrypt` é o KDF embutido no Node).
- Parâmetros: `N=16384, r=8, p=1`, chave derivada de 64 bytes, salt
  aleatório de 16 bytes por usuário (dois hashes da mesma senha são
  diferentes — testado).
- Formato guardado: `scrypt$v1$16384$8$1$<salt hex>$<hash hex>`.
- Verificação com `timingSafeEqual` (comparação em tempo constante).
- Regras: senha 8–128 caracteres (mínimo 8; sem exigência de símbolo
  — é um app de amigos, não um banco). E-mail validado no servidor
  (um `@`, domínio com ponto, 3–254 caracteres). Nome 1–80 caracteres.
- **Nunca:** texto claro, hash no bundle do cliente, hash no
  repositório, hash em log, hash em nenhuma resposta da API.

### 3.3 Sessões — token opaco + cookie httpOnly

- Na login bem-sucedido o servidor gera 32 bytes aleatórios
  (`base64url`, ~43 caracteres) e grava
  `msauth:session:<token>` com **TTL de 30 dias**; no navegador o
  token vai só no cookie:
  `ms_session=<token>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`
  (helpers `sessionCookieHeader()` / `clearSessionCookieHeader()` /
  `readSessionToken()` em `server/authlib.ts`).
- **Não há JWT e não há segredo de assinatura** — o token é opaco e
  o estado vive no Redis. Isso elimina a necessidade de qualquer
  variável `AUTH_SECRET`.
- `logout` apaga a chave no Redis e limpa o cookie.
- **A autorização é revalidada a cada request a partir do registro
  do usuário no Redis** (`requireSession()` lê a sessão e depois o
  `msauth:user:<id>`): conta que virou `pending`/`rejected` perde o
  acesso imediatamente, mesmo com o cookie ainda válido. O conteúdo
  da sessão nunca é confiado sozinho.
- O cliente guarda a sessão **só no cookie** (o navegador envia
  sozinho por ser mesma origem). Nada de token em `localStorage`.
  O usuário logado vive em memória no React; no boot o cliente chama
  `me` para saber quem está logado.

### 3.4 Papéis e aprovação (bootstrap do admin)

- **Primeira conta = administradora.** A reserva é atômica: o
  cadastro faz `SET msauth:meta:admin-id <id> NX` — se dois
  cadastros simultâneos disputarem, só um vence; o perdedor vira
  usuário comum pendente. (O perdedor nunca vira admin por engano.)
- **Conta nova nasce `pending` e não entra** (`login` responde `403
  account_pending`; `me` e todo o resto também).
- **Regra operacional: o Pablo se cadastra primeiro, logo após o
  deploy da Frente 2.** Se um amigo chegar antes dele, o amigo vira
  o admin — a recuperação é: o amigo aprova a conta do Pablo e, no
  painel, promove o Pablo a admin (`set-role`); depois o Pablo pode
  rebaixar quem quiser. A Frente 2 **deve** incluir o `set-role` no
  painel justamente para esse caso.
- **Com `ADMIN_EMAIL` definido** (opcional, seção 2): só o cadastro
  com aquele e-mail pode reivindicar o primeiro admin. Outro e-mail
  cadastrado antes fica pendente e não consome a vaga — quando o
  Pablo se cadastrar, ele vira o admin. Sem a variável, vale só a
  ordem de chegada.
- Admin pode: listar usuários, aprovar, rejeitar, mudar papel
  (`set-role`). Rejeitar não apaga a conta — ela fica `rejected` e
  o login responde `403 account_rejected`; o admin pode aprovar
  depois (aprovar é idempotente: aprovar quem já está aprovado
  devolve a conta sem erro).
- **Não rebaixar o último admin:** `set-role` para `user` no único
  admin aprovado responde `400 last_admin`.
- Não há "excluir conta" na v1 (rejeitar basta; exclusão é
  destrutiva e irreversível — fica para depois, se ele pedir).
- Senha esquecida (desde 24/12/2026): o admin gera um link de uso único, ver
  `create-reset` / `reset-password` em `API-CONTRACT.md`.

### 3.5 Rate limiting (em `server/authlib.ts`, `checkRateLimit()`)

- Login por IP: **10 tentativas / 15 min**; login por e-mail naquele
  IP: **5 / 15 min**, zerado quando a pessoa entra (errar a senha de
  alguém não bloqueia o dono da conta em outro IP); login por e-mail
  somando todos os IPs: **100 / 15 min** (contra ataque distribuído);
  cadastro por IP: **5 / hora**.
- Implementação: `INCR` atômico + `EXPIRE` na primeira batida da
  janela. Estourado → `429 too_many_attempts` (mensagem genérica, sem
  dizer qual dos limites estourou).
- O IP vem de `x-forwarded-for` (primeiro da lista) com fallback para
  o IP da conexão — a Vercel sempre preenche o header.

### 3.6 O que NÃO vai para o servidor

- **A chave da API da Steam em texto aberto NUNCA vai para o servidor**
  (nem em `sync-profiles` — o servidor ignora qualquer campo `apiKey`
  que chegar). Desde 26/12/2026 ela PODE ser guardada na conta, mas só
  criptografada (AES-256-GCM, `server/steamKeys.ts`, via
  `save-steam-key` — ver seção 4.2): o servidor guarda só o valor
  cifrado em `msauth:steamkey:<accountId>:<steamId>`, e o cliente só
  recebe `hasStoredKey: boolean`. Sem a op, a chave continua só no
  `localStorage` de cada navegador, como antes.
- O token do Redis (`KV_REST_API_TOKEN`) nunca aparece em log, em
  resposta ou no cliente.

---

## 4. Contrato da API de autenticação (para a Frente 2)

### 4.1 Forma — um arquivo, `POST /api/auth`, com `op`

Segue o padrão do projeto (`POST /api/steam` com `{op, ...}`), pelo
mesmo motivo: um arquivo só, mesmo envelope de erro
(`{ "error": { "code", "message" } }`, mensagens em pt-BR), e o
deploy por upload arquivo a arquivo penaliza arquivo demais.
`api/auth.ts` importa `server/kv.ts` e `server/authlib.ts` — **atenção ao
detalhe do TypeScript: o projeto usa `moduleResolution: NodeNext`,
então os imports entre arquivos de `api/` precisam do sufixo `.js`
(`import { ... } from "./kv.js"`)**; sem ele o typecheck quebra.
`vercel.json` já inclui `api/auth.ts` com `maxDuration: 30` (login é
rápido — scrypt + ~6 comandos Redis — 30 s é folga; não precisa dos
60 s do Deadlock).

Método diferente de POST → `405 method_not_allowed`. Corpo inválido
(não-JSON) → `400 invalid_body`. Sem KV configurado, **qualquer op**
responde `503 auth_not_configured` (é o erro que o cliente usa para
mostrar "o banco de contas ainda não foi criado").

### 4.2 Operações

#### `register` — criar conta (pública, com rate limit)

Request:

```json
{ "op": "register", "name": "Pablo", "email": "pablo@exemplo.com",
  "password": "senha-com-8-ou-mais", "steamId": "76561199009613828" }
```

- `steamId` é opcional (pode ser omitido ou `null`); se vier, tem que
  ter 17 dígitos, senão `400 invalid_steamid`.
- Validações: `400 invalid_name` / `400 invalid_email` / `400
  invalid_password` (menos de 8 ou mais de 128 caracteres).
- E-mail já cadastrado → `409 email_taken` (mensagem genérica:
  "Já existe uma conta com esse e-mail."). A reserva do e-mail é
  atômica (`SET msauth:email:<hash> <id> NX` antes de gravar o
  usuário; se perder a corrida, `409`).
- Rate limit de cadastro por IP → `429 too_many_attempts`.
- Response `201`:

```json
{ "user": { "id": "…", "name": "Pablo", "email": "pablo@exemplo.com",
  "role": "admin", "status": "approved", "steamId": "76561199009613828",
  "createdAt": "2026-12-23T…", "approvedAt": "2026-12-23T…",
  "approvedBy": "…", "lastLoginAt": null } }
```

  (`approvedAt`/`approvedBy` preenchidos só quando vira admin
  automaticamente; conta comum vem com `role: "user"`,
  `status: "pending"`, `approvedAt: null`.)
- **Cadastro NÃO inicia sessão:** mesmo o admin recém-criado precisa
  fazer login em seguida. Um único caminho de código, sem exceção.
- Sequência no servidor: validar → rate limit → `GET
  msauth:email:<hash>` (se existir, `409`) → hash da senha →
  `SET email NX` → `SET user` → `SADD msauth:users <id>` → tentar
  reivindicar admin (`SET msauth:meta:admin-id <id> NX` quando ainda
  não há admin e o e-mail passa no filtro `ADMIN_EMAIL`, se definido;
  se vencer, `role=admin, status=approved`) → `201`.

#### `login` — entrar (pública, com rate limit)

Request: `{ "op": "login", "email": "…", "password": "…" }`

- Rate limit por IP **e** por e-mail antes de qualquer leitura de
  usuário → `429 too_many_attempts`.
- E-mail inexistente **ou** senha errada → `401 invalid_credentials`
  ("E-mail ou senha inválidos.") — a mesma resposta nos dois casos,
  para não revelar quais e-mails existem.
- Conta `pending` (com a senha certa) → `403 account_pending`
  ("Sua conta ainda está aguardando aprovação do administrador.").
- Conta `rejected` → `403 account_rejected`.
- Sucesso → `200` + `Set-Cookie: ms_session=…` (ver 3.3) + corpo:

```json
{ "user": { "id": "…", "name": "Pablo", "email": "…", "role": "admin",
  "status": "approved", "steamId": "…", "createdAt": "…",
  "approvedAt": "…", "approvedBy": "…",
  "lastLoginAt": "2026-12-23T…" } }
```

  (atualiza `lastLoginAt` no registro — 1 `SET` a mais.)
- O cliente, após o login, chama `me` e depois sincroniza os perfis
  locais (seção 5).

#### `logout` — sair (exige sessão)

Request: `{ "op": "logout" }` → apaga `msauth:session:<token>` e
responde `200 { "ok": true }` com o cookie limpo
(`clearSessionCookieHeader()`). Sem sessão → `401
not_authenticated` (mesmo assim limpa o cookie, por higiene).

#### `me` — quem está logado (exige sessão aprovada)

Request: `{ "op": "me" }` → `200`:

```json
{ "user": { "…PublicUser…" },
  "profiles": [ { "id": "pabim", "name": "Pabim",
                  "steamId": "76561199009613828",
                  "hasStoredKey": true } ],
  "activeId": "pabim" }
```

- `profiles`/`activeId` vêm de `msauth:profiles:<userId>`; sem
  sincronização prévia, `profiles: []`, `activeId: null`.
- `hasStoredKey` diz se a conta tem uma chave da Steam guardada para
  aquele perfil (ver `save-steam-key` abaixo) — o valor da chave nunca
  volta do servidor.
- Sem sessão → `401 not_authenticated`; conta pendente/rejeitada →
  `403 account_pending` / `403 account_rejected` (a revalidação da
  seção 3.3).

#### `sync-profiles` — subir os perfis Steam do navegador (exige sessão)

Request:

```json
{ "op": "sync-profiles",
  "profiles": [ { "id": "pabim", "name": "Pabim",
                  "steamId": "76561199009613828" } ],
  "activeId": "pabim" }
```

- Validação: até 20 perfis; cada um com `id` (string não vazia),
  `name` (1–80) e `steamId` de 17 dígitos; ids únicos; `activeId`
  precisa ser um dos ids (ou `null`). Senão `400
  invalid_profiles`.
- **Qualquer campo `apiKey` no request é ignorado e descartado** —
  a chave da Steam só é persistida por `save-steam-key` (abaixo),
  nunca por aqui.
- Grava `msauth:profiles:<userId>` (sobrescreve; `updatedAt` = hora
  da escrita) → `200` com o mesmo `{ profiles, activeId }`
  guardado.
- Remover um perfil da lista apaga a chave guardada dele
  (`msauth:steamkey:<userId>:<steamId>`), para não deixar segredo órfão.
- O cliente chama após o login (merge, seção 5) e sempre que o
  usuário adicionar/remover/renomear um perfil local.

#### `save-steam-key` / `delete-steam-key` — chave da Steam guardada na conta (26/12/2026, exige sessão)

Request: `{ "op": "save-steam-key", "steamId": "…", "apiKey": "…" }`
→ `200 { ok: true, steamId, hasStoredKey: true }`.
Request: `{ "op": "delete-steam-key", "steamId": "…" }`
→ `200 { ok: true, steamId, hasStoredKey: false }` (idempotente).

- **Criptografia (`server/steamKeys.ts`):** AES-256-GCM, chave derivada
  por SHA-256 de `process.env.STEAM_KEY_ENCRYPTION_SECRET` (segredo
  aleatório de 32 bytes, base64, só como variável de ambiente no
  Vercel — tipo `sensitive`, Production + Preview; nunca em código,
  arquivo ou commit). IV aleatório de 16 bytes por chave. Formato
  versionado: `v1:<iv base64url>:<ciphertext+tag base64url>`.
  Sem o segredo → `503 key_storage_not_configured` e o comportamento
  antigo (chave só no navegador) continua.
- **Onde fica:** `msauth:steamkey:<accountId>:<steamId>` no mesmo Redis
  do login. Uma chave por perfil Steam da conta; o valor nunca volta
  ao cliente — `me` só devolve `hasStoredKey`.
- **Verificação antes de guardar:** o servidor chama
  `GetPlayerSummaries` com a chave; chave recusada (401/403) → `400
  invalid_api_key` e nada é guardado; formato fora de 32 hex → `400
  invalid_api_key`; Steam sem responder → `502 steam_unavailable`.
- **Resolução (`api/steam.ts`):** apiKey explícita no corpo → chave
  guardada da conta da sessão para aquele `steamId` → env
  `STEAM_API_KEY` → qualquer outra chave guardada da mesma conta (a do
  perfil ativo primeiro), para amigos na comparação e para o `resolve`
  de nome vanity, que ainda não tem `steamId`. A busca é sempre restrita
  à conta logada: uma conta nunca usa a chave guardada de outra (na
  comparação, cada coluna usa a chave de quem está vendo).
- **Perda do segredo:** se `STEAM_KEY_ENCRYPTION_SECRET` for apagado
  ou trocado, as chaves guardadas viram lixo indecifrável (o load
  devolve null) e cada usuário cola a chave de novo, uma vez. O
  segredo é o único dado sem o qual as chaves guardadas não valem nada
  — tratá-lo como credencial.
- **Custo:** uma chave cifrada tem ~100 bytes; uma leitura a mais no
  Redis por chamada da Steam. Plano gratuito cobre com folga.

#### `list-users` — painel do admin (só admin)

Request: `{ "op": "list-users" }` → `200`:

```json
{ "users": [ { "id": "…", "name": "…", "email": "…", "role": "user",
  "status": "pending", "steamId": "…", "createdAt": "…",
  "approvedAt": null, "approvedBy": null, "lastLoginAt": "…",
  "profiles": [ { "id": "…", "name": "…", "steamId": "…" } ],
  "profilesUpdatedAt": "2026-12-23T…" } ] }
```

- Ordenado por `createdAt` crescente (quem pediu primeiro, primeiro).
- `profiles`/`profilesUpdatedAt` vêm de `msauth:profiles:<userId>`
  de cada um (vazio/`null` quando nunca sincronizou). É assim que o
  Pablo vê os perfis de cada amigo.
- Não-admin → `403 forbidden`. Leitura em 2 comandos: `SMEMBERS
  msauth:users` + `MGET` dos `msauth:user:<id>` (e outro `MGET`
  dos perfis — ou um pipeline; tanto faz, são poucos usuários).

#### `approve` / `reject` — aprovar ou rejeitar (só admin)

Request: `{ "op": "approve", "userId": "…" }` (idem `reject`) →
`200 { "user": { "…PublicUser…" } }`.

- Usuário inexistente → `404 user_not_found`.
- `approve` em quem já está aprovado é idempotente (devolve a conta).
- `approve` preenche `approvedAt` (agora) e `approvedBy` (id do
  admin). `reject` preenche `status: "rejected"` (mantém
  `approvedAt`/`approvedBy` como estavam).
- Admin não pode rejeitar a si mesmo → `400 cannot_reject_self`
  (rejeitar o próprio admin travaria o painel sem outro admin).

#### `set-role` — mudar papel (só admin)

Request: `{ "op": "set-role", "userId": "…", "role": "admin" }`
(`role` só aceita `"admin"` ou `"user"`, senão `400 invalid_role`).

- Usuário inexistente → `404 user_not_found`.
- Rebaixar o **único** admin aprovado para `user` → `400 last_admin`
  (admin rejeitado ou pendente não conta; com poucos usuários,
  ler todos via `list-users` interno é barato).
- `200 { "user": { "…PublicUser…" } }`.

### 4.3 Tabela de erros

| HTTP | `code` | Quando |
| --- | --- | --- |
| 400 | `invalid_body` | corpo não-JSON |
| 400 | `invalid_name` / `invalid_email` / `invalid_password` / `invalid_steamid` | validação do cadastro |
| 400 | `invalid_profiles` | `sync-profiles` fora das regras |
| 400 | `invalid_role` / `last_admin` / `cannot_reject_self` | `set-role` / `reject` inválidos |
| 401 | `invalid_credentials` | e-mail inexistente ou senha errada |
| 401 | `not_authenticated` | sem cookie ou sessão expirada |
| 403 | `account_pending` | conta aguardando aprovação |
| 403 | `account_rejected` | conta rejeitada |
| 403 | `forbidden` | não-admin em op de admin |
| 404 | `user_not_found` | `approve`/`reject`/`set-role` de id inexistente |
| 405 | `method_not_allowed` | método ≠ POST |
| 409 | `email_taken` | e-mail já cadastrado |
| 429 | `too_many_attempts` | rate limit (login ou cadastro) |
| 503 | `auth_not_configured` | KV não existe / env vars ausentes |
| 500 | `internal_error` | erro inesperado (sem detalhes vazados) |

### 4.4 Proteger as APIs existentes (obrigatório — é o que faz o portão ser real)

Só esconder a UI atrás do login não fecha a porta: quem soubesse a
URL chamaria `/api/deadlock?op=hero-roster` direto e leria o
glossário sem login. Por isso a Frente 2 **deve** colocar o
`requireSession()` de `server/authlib.ts` no topo dos handlers de
`api/steam.ts` e `api/deadlock.ts` (antes de qualquer `op`):

```ts
import { AuthApiError, requireSession } from "../server/authlib.js";
// no início do handler, antes do switch de op:
try {
  await requireSession(req);
} catch (e) {
  if (e instanceof AuthApiError) {
    return res.status(e.status).json({ error: { code: e.code, message: e.message } });
  }
  throw e;
}
```

- Isso exige somar `headers` ao tipo `VercelRequest` local desses
  dois arquivos (`headers?: Record<string, string | string[] |
  undefined>`).
- Consequência: as verificações ao vivo por `curl` passam a precisar
  de um cookie de sessão (login no navegador → copiar o cookie) —
  e o `503 auth_not_configured` passa a valer para elas também
  enquanto o KV não existir. Registrar isso no relatório da Frente 2.
- `POST /api/auth` é a única API pública (o `register`/`login`
  precisam ser alcançáveis sem sessão, por definição).

---

## 5. Sincronização dos perfis Steam (localStorage → servidor)

Hoje os perfis vivem só em `localStorage` (`monitor-steam:users`,
`monitor-steam:active-user`), com o Pabim pré-carregado
(`76561199009613828`). Para o Pablo ver os perfis dos amigos, o
cliente passa a espelhar essa lista no servidor — sem mudar o que o
usuário vê, e sem enviar a chave da Steam no `sync-profiles` (a chave
só vai ao servidor pela op própria, `save-steam-key`, criptografada —
ver seção 4.2).

**Regras atuais (`client/src/profiles.ts`):**

1. **Uma lista por conta** em `monitor-steam:users:<accountId>`. No login,
   a lista do servidor manda: perfil removido em outro aparelho não volta.
   A `apiKey` vem do navegador; `hasStoredKey` vem do servidor (diz se
   há uma chave guardada na conta para o perfil).
2. **Mudança local** (adicionar/remover/renomear/trocar) é gravada com
   `dirty: true` e enviada por `sync-profiles`; `dirty` cai quando o
   servidor confirma. Só uma lista `dirty` é unida à do servidor.
3. **Ao sair**, a lista e as chaves da conta são apagadas do navegador (se
   ainda houver mudança pendente, a lista fica, sem as chaves). A lista
   antiga, sem conta (`monitor-steam:users`), é adotada uma única vez: pela
   sessão já aberta ou, após um login, se a pessoa confirmar.
4. **Trocar de aparelho:** os perfis descem do servidor; com uma chave
   guardada na conta (`save-steam-key`), o Monitor/Card/Biblioteca/
   Conquistas funcionam sem colar a chave de novo — o servidor resolve
   a guardada. Sem chave guardada (e sem `STEAM_API_KEY` no servidor),
   a chave precisa ser colada de novo naquele aparelho.
5. O `localStorage` continua sendo o cache local (o app funciona
   offline da sincronização se o `sync-profiles` falhar — falhar
   aberto no cliente, com aviso discreto; nunca travar o app por
   causa do sync).

---

## 6. Fluxo de cada caso de uso (cliente — Frente 2)

1. **Boot:** `POST /api/auth {op:"me"}`.
   - `200` → guardar o usuário em memória, renderizar o app normal
     (a tela de chave da Steam continua existindo dentro do app).
   - `401` → tela de Login (formulário + link "Criar conta").
   - `403 account_pending` → tela "Conta criada — aguardando
     aprovação do administrador." (com botão de sair).
   - `403 account_rejected` → tela "Sua conta foi rejeitada.".
   - `503 auth_not_configured` → tela "O login ainda não foi
     configurado — o banco de contas não existe." (é o sinal de que
     falta o passo manual da seção 2).
2. **Login:** formulário e-mail + senha → `login`. Erro `401` mostra
   "E-mail ou senha inválidos."; `403 pending/rejected` mostra a
   tela correspondente; `429` mostra "Muitas tentativas — tente de
   novo em alguns minutos."
3. **Cadastro:** formulário nome + e-mail + senha + SteamID opcional
   (aceitar link do perfil também, reutilizando o `resolve` — mas o
   SteamID vai cru para o servidor; a resolução, se houver, é no
   cliente antes de enviar). Sucesso (`201`) → tela "Conta criada.
   Aguarde a aprovação do administrador." — **não** loga sozinho.
   Se `role: "admin"` (primeiro cadastro), a tela diz "Conta de
   administrador criada — faça login."
4. **Admin (Pablo):** no app logado, uma área "Usuários" (só aparece
   para `role: "admin"`): lista de `list-users` com nome, e-mail,
   status, data do pedido e os perfis Steam de cada um (nome +
   SteamID com link para `steamcommunity.com/profiles/<steamId>`),
   e botões **Aprovar** / **Rejeitar** / **Tornar admin** /
   **Tornar usuário comum**. Após cada ação, recarregar a lista.
5. **Portão geral:** nada do app renderiza antes do `me` com
   sucesso — inclusive o botão "Glossário de Deadlock" da tela de
   chave da Steam, que hoje é público: ele some da tela de chave e
   o glossário passa a viver só dentro do app logado.
6. **Sair:** botão de logout → `logout` → voltar para a tela de login.

---

## 7. Código entregue pela Frente 1 (testado)

| Arquivo | O quê |
| --- | --- |
| `server/kv.ts` (~7 KB) | Cliente do Upstash Redis via REST (`fetch` puro): `kvCommand`, `kvPipeline`, `kvGet/Set/Del/Incr/Expire/SAdd/SMembers/SCard/MGet`, `kvConfigured()`, `KvError`. Lê `KV_REST_API_URL`/`KV_REST_API_TOKEN` com fallback `UPSTASH_REDIS_REST_*`. |
| `server/authlib.ts` (~13 KB) | `hashPassword`/`verifyPassword` (scrypt), `newSessionToken`, cookie (`sessionCookieHeader`, `clearSessionCookieHeader`, `readSessionToken`), `createSession`/`deleteSession`, `getSessionUser`, `requireSession`/`requireAdmin`, validadores (`isValidEmail`, `isValidPassword`, `isValidName`, `isValidSteamId`, `normalizeEmail`), `checkRateLimit` + `RATE_LIMITS`, chaves Redis (`userKey`, `emailKey`, `sessionKey`, `profilesKey`, `rateLimitKey`, `USERS_SET`, `ADMIN_CLAIM_KEY`), tipos `AuthUser`/`PublicUser`/`SteamProfileRef`. |
| `vercel.json` | `api/auth.ts` com `maxDuration: 30` já incluído. |

**Testes executados em 23/12/2026** (script em `/tmp/auth-test.mjs`,
compilando `api/` com `tsc` para `/tmp/auth-build` e rodando no Node
24): 7/7 passaram — hash/verify (senha certa, errada, hash
adulterado, formato inválido), salt aleatório, `toPublicUser` sem
`passwordHash`, cookie (flags `HttpOnly; Secure; SameSite=Lax;
Path=/; Max-Age=2592000`, parse e limpeza), validadores, KV ausente
→ `kv_not_configured`, `requireSession` sem cookie → `401
not_authenticated`. **Typecheck do projeto passa** (`npm run
typecheck`: cliente + `api/`). Não foi feito teste ao vivo contra o
Redis — não existe banco ainda; a Frente 2 testa contra o banco real
depois do passo manual (ver checklist abaixo).

**Limite de tamanho de arquivo (deploy):** `kv.ts` e `authlib.ts`
somam ~20 KB — longe do teto de ~98 KB por argumento do script de
deploy. O `api/auth.ts` da Frente 2 deve ficar abaixo disso também
(estimativa: 15–20 KB); se passar, dividir os handlers em
`api/auth/*.ts` não é possível no roteamento da Vercel — melhor
manter um arquivo enxuto.

---

## 8. O que a Frente 2 precisa construir

1. **`api/auth.ts`** — handler `POST /api/auth` com o `switch` de
   `op` da seção 4.2, usando `kv.ts` + `authlib.ts`. Esqueleto
   sugerido: validar método → `JSON.parse` do body com try/catch →
   `if (!kvConfigured()) 503 auth_not_configured` → switch por op
   → cada handler numa função (`handleRegister`, `handleLogin`,
   `handleLogout`, `handleMe`, `handleSyncProfiles`,
   `handleListUsers`, `handleApprove`, `handleReject`,
   `handleSetRole`). Converter `KvError`/`AuthApiError` para o
   envelope `{ error: { code, message } }` com o status certo;
   qualquer outro erro → `500 internal_error` sem vazar detalhes.
   O IP para rate limit: `x-forwarded-for` (primeiro item) ou
   `"unknown"`.
2. **Portão em `api/steam.ts` e `api/deadlock.ts`** — `requireSession()`
   no topo do handler (seção 4.4) + somar `headers` ao
   `VercelRequest` local. Não mexer em nenhuma `op` existente.
3. **Cliente (`client/src/`)** — idealmente um `auth.ts` novo
   (funções `authMe`, `authLogin`, `authRegister`, `authLogout`,
   `authSyncProfiles`, `authListUsers`, `authApprove`, `authReject`,
   `authSetRole`, tipos `PublicUser`/`AuthMeResponse`) + o portão no
   `App.tsx` (seção 6) + telas de Login/Cadastro/Aguardando + painel
   do admin + merge de perfis (seção 5). Não tocar em `card.ts` /
   `matchCard.ts` (motor de Canvas) nem no app do Muse.
4. **Docs** — atualizar `docs/API-CONTRACT.md` com o `/api/auth`
   (esta decisão é a fonte; o contrato da seção 4.2 entra lá
   resumido) e registrar o deploy no `NEXT-TASKS.md` (item 21).
5. **Deploy + verificação** com o script
   `~/workspace/monitor-steam-vercel-deploy.py`, nesta ordem:
   - [ ] Pablo criou o banco (seção 2) — confirmar vendo
     `KV_REST_API_URL` em Settings → Environment Variables.
   - [ ] `npm run typecheck` e `npm run build` passam.
   - [ ] Deploy sobe; a home mostra a tela de login (não o app).
   - [ ] **Pablo se cadastra primeiro** (vira admin) e entra;
         segundo cadastro (um amigo, ou conta de teste) nasce
         pendente e não entra; o Pablo aprova no painel e o amigo
         entra; rejeitar tira o acesso mesmo com o cookie válido.
   - [ ] Perfis: o Pabim do `localStorage` do Pablo aparece no
         painel do admin; adicionar um perfil novo sincroniza.
   - [ ] `curl` em `/api/deadlock?op=hero-roster` sem cookie → 401.
   - [ ] Deadlock ao vivo segue 183 partidas, 91 vitórias, 49,7%,
         KDA 3,05 (última conferência 22/12/2026) — nada de Deadlock
         foi tocado, só o portão.

## 9. Riscos e pontos em aberto

- **O Pablo precisa fazer o passo manual.** É 1 ação de ~3 minutos,
  mas sem ela nada funciona. O erro `503` existe justamente para
  deixar isso óbvio em vez de falhar silenciosamente.
- **Primeiro cadastro vira admin.** Se alguém se cadastrar antes do
  Pablo, a recuperação depende dessa pessoa (seção 3.4) — por isso
  ele deve se cadastrar imediatamente após o deploy, e por isso
  existe a opção `ADMIN_EMAIL`.
- **Recuperação de senha:** feita em 24/12/2026 por link gerado pelo admin.
- **Limite de comandos do plano gratuito** — folga de 15× a 50×
  (seção 1.1). Se um dia o app crescer muito, o próximo passo é o
  plano pay-as-you-go do Upstash, não outra arquitetura.
- **Sessão de 30 dias sem refresh** — o cookie dura 30 dias e some
  (TTL no Redis + Max-Age no cookie, juntos). Não há "lembrar de
  mim" separado nem renovação deslizante na v1; expirar e logar de
  novo é o comportamento.
