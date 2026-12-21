# Monitor Steam (standalone)

Versão standalone do app Monitor Steam, pronta para deploy na Vercel — com
troca de usuário da Steam no topo, para cada pessoa usar com o próprio perfil.

- **Dashboard**: perfil, jogo atual/última sessão, horas totais e das últimas 2
  semanas, jogos recentes, mais jogados, biblioteca com busca e detalhes por
  jogo, histórico diário de horas.
- **Card compartilhável**: retrato 4:5, story 9:16 e quadrado 1:1, 3 temas,
  texto editável, download em PNG.
- **Deadlock**: win rate, partidas, KDA, top 3 heróis, top 3 itens (all time),
  vitórias por patrono (Hidden King x Archmother), forma recente (últimas 10),
  melhores partidas por herói e card animado com som (fala do patrono
  primeiro, depois a do herói, tema do jogo ao fundo).

## Como funciona a chave da API Steam

- A chave **não** está no código. No servidor ela vem da variável de ambiente
  `STEAM_API_KEY` (configure no dashboard da Vercel). Sem ela, cada usuário
  cola a própria chave na interface (criada grátis em
  `steamcommunity.com/dev/apikey`) — ela fica só no `localStorage` do navegador
  dele. Os stats de Deadlock não precisam de chave (API comunitária pública).

## Rodar localmente

```bash
npm install
npm run dev
```

## Deploy na Vercel

O projeto é um app Vite (`npm run build` → `dist/`) + Serverless Functions em
`api/` (proxy da Steam Web API e da API comunitária do Deadlock). Basta
importar o repositório na Vercel; o `vercel.json` já configura o resto.
