# Monitor Steam

Painel da Steam e do Deadlock, com contas aprovadas por um administrador.
React + Vite no navegador, Vercel Functions no servidor e Upstash Redis para
contas, cache e histórico.

- **Monitor, Biblioteca e Conquistas**: horas, jogos, horas por dia e
  caça-conquistas, com os jogos mais fáceis de fechar em toda a biblioteca.
- **Card**: imagem do jogo em três formatos, e card animado de partidas.
- **Comparar**: até quatro perfis lado a lado.
- **No celular**: dá para instalar pelo botão no topo; abre em tela cheia, com
  ícone próprio.
- **Deadlock**
  - Meu jogo: rank, evolução por semana, comparação com o próprio rank, antes e
    depois do patch, com quem jogar no seu rank, hábitos (sequências, sessões, horários), metas semanais, linha do tempo das partidas, retrospectiva da temporada.
  - Builds: as mais jogadas de cada herói, com vitórias, compras e confrontos.
  - Heróis e Meta: builds, itens com impacto na vitória, confrontos e
    tendências, por período e rank.
  - Novidades: patches traduzidos, o que mudou nos seus heróis, movimento do jogo e avisos no Discord, com resumo da semana.
  - Mapa: objetivos, caixas, criaturas, tempos e rotas de farm sugeridas.
  - Lore: o mundo do jogo, resumido a partir das histórias dos heróis, e 26 conversas reais entre eles, traduzidas e com a voz original.

## Pastas

| Pasta | O que tem |
| --- | --- |
| `api/` | endpoints públicos: **todo arquivo aqui vira uma rota** |
| `server/` | código usado pelos endpoints |
| `shared/` | tipos e contas usados dos dois lados |
| `client/src/` | o app |
| `docs/API-CONTRACT.md` | operações, parâmetros e erros |

## Variáveis de ambiente

| Nome | Para quê |
| --- | --- |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Redis. Criadas pela integração Upstash; sem elas ninguém entra |
| `CRON_SECRET` | coleta diária e avisos do Discord |
| `STEAM_API_KEY` | opcional. Sem ela, cada pessoa cola a própria chave, que fica no navegador e, com o segredo abaixo, também na conta. Perfil sem nenhuma chave no servidor só tem as horas registradas quando o app é aberto |
| `STEAM_KEY_ENCRYPTION_SECRET` | opcional. Segredo aleatório que criptografa as chaves da Steam guardadas nas contas |

## Comandos

```bash
npm install
npm run dev        # só o cliente; VITE_API_BASE aponta para um servidor publicado
npm run typecheck
npm test
npm run build
npx vercel deploy  # preview; --prod publica
```

Os dados de Deadlock vêm de [deadlock-api.com](https://deadlock-api.com), feita
pela comunidade e sem relação com a Valve.
