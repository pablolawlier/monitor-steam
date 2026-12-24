// Deadlock hero glossary — "Como jogar" guide text (pt-BR).
//
// Every point below comes from the Lab research of 22/12/2026
// (`~/workspace/research_notes/deadlock-glossary-20261222/report.md`,
// Ranked Beta Season 2, patch 30/11/2026). Nothing here is invented:
// the text is generic per the game's own hero type (`hero_type`) and
// per the game's general mechanics — it never claims hero-specific
// numbers, matchups or builds, which come from the API instead.
//
// Section references (§) point at the research report so any claim can
// be checked there. The 8 items the report marks NOT CONFIRMED are
// not used anywhere in this file.

export interface HeroGuideSection {
  title: string;
  points: string[];
}

export interface HeroGuide {
  /** Portuguese label for the game's hero_type. */
  roleLabel: string;
  /** One line: what this type does in a team. */
  roleLine: string;
  sections: HeroGuideSection[];
}

export const HERO_TYPE_LABELS: Record<string, string> = {
  mystic: "Místico",
  brawler: "Lutador",
  assassin: "Assassino",
  marksman: "Atirador",
  healer: "Curandeiro",
};

export const COMPLEXITY_LABELS: Record<number, string> = {
  1: "Fácil",
  2: "Médio",
  3: "Difícil",
  4: "Muito difícil",
};

/** Where the guide text comes from (shown as a footnote in the tab). */
export const GUIDE_SOURCES =
  "Guia a partir da pesquisa do Lab de 22/12/2026 (Ranked Beta Season 2, 05/11/2026–11/03/2027, patch 30/11/2026): lanes e papéis (§1), almas e farm (§2), economia e itens (§3), habilidades (§4), patronos e objetivos (§5), fases do jogo (§6), teamfights (§7), ziplines (§8) e erros comuns (§10). Os números do herói (win rate, itens, builds, confrontos) vêm da API comunitária do Deadlock.";

const LANING: HeroGuideSection = {
  title: "Na lane (0–10 min)",
  points: [
    "Empurre a primeira onda além do meio: dá espaço para contestar os orbes sem ficar sob o Guardian inimigo.",
    "Last hit com a arma, não com habilidade — os cooldowns podem ser necessários para a troca.",
    "Orbe flutuante verde é seu: garanta com um tiro só. Orbe laranja do inimigo: atire para negar (deny).",
    "Compre aos 800 almas, não guarde para 1.600 — o primeiro item muda a lane mais do que economizar para o segundo.",
    "Não mergulhe no Guardian antes das 12:00: a armadura dele torna o push duas vezes menos eficiente.",
    "Antes de derrubar o Guardian, compre na loja lateral da lane — ela fecha para sempre quando ele cai.",
  ],
};

const FARM: HeroGuideSection = {
  title: "Farm e almas",
  points: [
    "Almas são moeda e experiência ao mesmo tempo — e gastar almas em itens nunca atrasa o nível, porque o nível conta o total já ganho.",
    "Em dupla, cada jogador recebe 54% das almas do trooper; sozinho, 100%.",
    "Acampamentos neutros: pequenos a partir de 2:00, médios a partir de 5:00, grandes e Sinner's Sacrifice a partir de 8:00. Acampamentos não geram orbes, então não podem ser negados.",
    "Empurre a onda antes de rotacionar — deixar uma onda para trás é perder almas e deixar o Guardian tomando dano.",
    "Urn nasce às 10:00 e depois a cada 5 minutos; o primeiro Rift aparece por volta das 11:00. Mandar 2 jogadores para o Rift, não 6.",
    "Nunca ande de volta para a lane a pé — a zipline é muito mais rápida. E não ande de zipline direto para dentro de uma luta: o inimigo pode derrubar você.",
  ],
};

const ABILITIES: HeroGuideSection = {
  title: "Habilidades e upgrades",
  points: [
    "As 3 primeiras habilidades podem ser desbloqueadas em qualquer ordem — escolha a que vence os 2 primeiros minutos da lane.",
    "A ultimate só desbloqueia aos 3.800 de almas (boon 7). Desbloqueios não podem ser reembolsados.",
    "T1s primeiro nas habilidades-chave: custam 1 ponto e frequentemente mudam muito a habilidade (cooldown menor, carga extra, mais dano).",
    "T3 custa 5 pontos — guarde para upgrades que mudam como a habilidade funciona, como um corte grande de cooldown ou imunidade a controle.",
    "Upgrade rápido: segure Alt esquerdo + tecla da habilidade. Dá para desfazer um upgrade em até 10 segundos, desde que nenhuma habilidade tenha sido usada.",
    "A maioria das habilidades escala com poder de espírito (itens de Espírito): dano da habilidade = dano base + (poder de espírito × coeficiente).",
  ],
};

const TEAMFIGHT: HeroGuideSection = {
  title: "Teamfight",
  points: [
    "Jogue dentro dos limites do kit do seu herói: o kit decide onde você deve ficar, o que fazer e quanto risco pode correr.",
    "Antes de lutar, quatro perguntas: consigo chegar antes da luta acabar? Temos vantagem de número/ultimates? Qual é a condição de vitória de cada time? A luta já está perdida?",
    "Nos primeiros ~20 minutos, pense em lutas como meio de conseguir almas e Walkers, não abates.",
    "Não gaste a ultimate grande cedo demais — nem guarde para sempre. E não gaste ult defensiva antes do objetivo que ela precisa cobrir.",
    "Morte custa tempo fora do jogo: aos 5:00 são 8 segundos fora, e o tempo cresce ao longo da partida até o teto de 90 segundos.",
    "Foque o carry alimentado ou o suporte que o mantém vivo. Tanques não devem perseguir carry alimentado até a backline inimiga.",
  ],
};

const CLOCK: HeroGuideSection = {
  title: "O relógio da partida",
  points: [
    "Lane até ~10:00 · Urn às 10:00, Rift ~11:00 · Guardian perde a armadura aos 12:00 (dano +50%) — hora de levar a lane.",
    "Walkers e Mid-Boss a partir de ~20:00 — o Walker vale pelo slot de item tanto quanto pelas almas. Mid-Boss só com lane empurrada ou inimigo morto, nunca em números iguais e sem visão.",
    "Base a partir de ~30:00: Base Guardians → Shrines → Patrono, sempre com onda de troopers. Partidas duram tipicamente 30–45 minutos.",
  ],
};

const MISTAKES_GENERIC: HeroGuideSection = {
  title: "Erros comuns",
  points: [
    "Não garantir os orbes flutuantes — deixar orbe verde flutuando (o inimigo atira e rouba) e não negar os orbes laranja.",
    "Comprar só dano, sem Vitalidade — build só de dano morre antes de causar dano.",
    "Ignorar o Mid-Boss — o Rejuvenator dá vantagem enorme ao time que o toma.",
    "Comprar componente de item T4 no minuto 1, ou build espalhada que perde o bônus de investimento de 4.800 almas por categoria.",
    "Ignorar a Urn e o Rift — a melhor composição não vale nada sem contestar objetivos.",
    "Mandar o carry sozinho com a Urn — o portador é o alvo mais previsível do mapa.",
  ],
};

const GUIDES: Record<string, HeroGuide> = {
  marksman: {
    roleLabel: "Atirador",
    roleLine:
      "Carry de arma: o dano vem principalmente da arma, e o trabalho é sobreviver, farmar com eficiência e chegar ao spike de item — só então tomar conta da luta.",
    sections: [
      LANING,
      {
        title: "Farm e almas — o divisor do carry",
        points: [
          ...FARM.points,
          "O mediano briga cedo e morre; o bom sobrevive, farma (last hits + denies + acampamentos entre ondas) e chega ao spike de item.",
          "Priorize almas nas pessoas certas: 60k de almas num hard carry viram team wipe; os mesmos 60k num herói de utilidade valem muito menos.",
        ],
      },
      {
        title: "Itens",
        points: [
          "Build segue o tipo de dano do herói: carries de arma vão de itens de Arma primeiro.",
          "Acumular almas gastas numa categoria dá bônus passivo dela — 4.800 almas em Arma dão +28% de dano de arma. Build espalhada demais perde esse bônus.",
          "Comprar aos 800, não guardar para 1.600. Compras seguras de abertura: Extra Health (+210 de vida), Extended Magazine (+30% de munição, +8% de dano) ou Extra Spirit (+10).",
        ],
      },
      ABILITIES,
      TEAMFIGHT,
      CLOCK,
      MISTAKES_GENERIC,
    ],
  },
  mystic: {
    roleLabel: "Místico",
    roleLine:
      "Carry de espírito: o dano vem principalmente das habilidades, que escalam com poder de espírito — os itens de Espírito multiplicam o que o kit já faz.",
    sections: [
      LANING,
      FARM,
      {
        title: "Itens",
        points: [
          "Build segue o tipo de dano do herói: casters vão de itens de Espírito primeiro, depois o que faltar.",
          "Itens e pontos de habilidade se multiplicam: upgrades de carga combinam com Extra Charge/Rapid Recharge; de duração com Duration Extender; de cooldown com Superior Cooldown.",
          "Acumular almas gastas numa categoria dá bônus passivo dela — o primeiro alvo real é a linha de investimento de 4.800. Build espalhada demais perde esse bônus.",
        ],
      },
      ABILITIES,
      {
        title: "Teamfight",
        points: [
          ...TEAMFIGHT.points,
          "Ultimates grandes definem a luta — na maioria dos heróis, um upgrade de cooldown na ult vale mais que dano extra, porque significa mais teamfights com ela.",
        ],
      },
      CLOCK,
      MISTAKES_GENERIC,
    ],
  },
  brawler: {
    roleLabel: "Lutador",
    roleLine:
      "Frontline: inicia lutas, absorve dano e controle, cria espaço e protege a backline — o time joga em volta de quem entra primeiro.",
    sections: [
      LANING,
      FARM,
      {
        title: "Itens",
        points: [
          "Tanques e frontline vão de Vitalidade primeiro, depois dano.",
          "Acumular almas gastas numa categoria dá bônus passivo dela — o primeiro alvo real é a linha de investimento de 4.800. Build espalhada demais perde esse bônus.",
        ],
      },
      ABILITIES,
      {
        title: "Teamfight",
        points: [
          "O frontline entra primeiro e atrai fogo e cooldowns — mas espere o momento certo de engajar para o time acompanhar.",
          "Absorva cooldowns inimigos e proteja a backline em vez de perseguir carry alimentado até a backline inimiga.",
          "O mediano mergulha 1v5 porque “é tanque”; o bom engaja quando o time pode acompanhar.",
          ...TEAMFIGHT.points.slice(1),
        ],
      },
      CLOCK,
      MISTAKES_GENERIC,
    ],
  },
  assassin: {
    roleLabel: "Assassino",
    roleLine:
      "Roamer e caçador: vive de pressão de mapa, ganks e alvos isolados — raramente fica parado numa lane por muito tempo.",
    sections: [
      LANING,
      {
        title: "Farm e almas — pressão em vez de lane",
        points: [
          ...FARM.points,
          "O mediano fica parado numa lane; o bom vive de ganks, invasão de selva e pressão de mapa.",
          "Aplique pressão no mapa entre 8–15 min para o inimigo não sufocar o carry do seu time.",
        ],
      },
      ABILITIES,
      {
        title: "Teamfight",
        points: [
          "Puxar um inimigo mal posicionado para dentro do seu time transforma luta empatada em 6v5; puxar seu carry superextendido para fora de um gank salva a luta.",
          "Deslocamento vence lutas — chegue primeiro aos objetivos (zipline + boost) e saiba quando NÃO lutar: empurrar onda ou Walker em vez de chegar atrasado numa luta perdida.",
          ...TEAMFIGHT.points,
        ],
      },
      CLOCK,
      MISTAKES_GENERIC,
    ],
  },
  healer: {
    roleLabel: "Curandeiro",
    roleLine:
      "Suporte: cura, salvamentos e utilidade de time — abre mão de farm para manter o time vivo nas lutas caóticas e acertar as spells grandes.",
    sections: [
      LANING,
      {
        title: "Farm e almas — menos farm, mais time",
        points: [
          ...FARM.points,
          "O mediano disputa farm com o carry; o bom abre mão de farm para manter o time vivo.",
        ],
      },
      ABILITIES,
      {
        title: "Teamfight",
        points: [
          "O mediano tenta fazer o trabalho de outro papel — mergulhar por um abate, lutar corpo a corpo com kit de distância. O bom joga dentro do kit.",
          "Desloque inimigos para o time, salve aliados e desligue a condição de vitória inimiga (silenciar a ult grande, stunar o carry, focar o suporte).",
          ...TEAMFIGHT.points,
        ],
      },
      CLOCK,
      {
        title: "Erros comuns",
        points: [
          "Suporte mergulhando fundo por um abate; suporte lutando em alcance corpo a corpo quando o kit é de distância.",
          "Gastar a ultimate grande cedo demais, ou guardar a ultimate defensiva para depois do objetivo que ela precisa cobrir.",
          ...MISTAKES_GENERIC.points,
        ],
      },
    ],
  },
};

const FALLBACK_GUIDE: HeroGuide = {
  roleLabel: "Herói",
  roleLine:
    "O jogo não tem fila de papéis: você só escolhe o herói, e o kit dele decide onde ficar, o que fazer e quanto risco correr.",
  sections: [LANING, FARM, ABILITIES, TEAMFIGHT, CLOCK, MISTAKES_GENERIC],
};

/** Guide text for a hero_type (mystic/brawler/assassin/marksman/healer). */
export function heroGuideFor(heroType: string | null): HeroGuide {
  if (heroType && GUIDES[heroType]) return GUIDES[heroType] as HeroGuide;
  return FALLBACK_GUIDE;
}
