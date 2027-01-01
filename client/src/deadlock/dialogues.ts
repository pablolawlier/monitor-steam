// Conversas reais do jogo, escolhidas pelo que contam da história.
// Original: legendas em inglês que a Valve distribui com o jogo
// (citadel_generated_vo, lidas do espelho SteamDatabase/GameTracking-Deadlock).
// A tradução é do Monitor Steam. `audio` é o caminho do mp3 na API comunitária.

export interface Line {
  who: string;
  pt: string;
  en: string;
  audio: string;
}
export interface Scene {
  id: string;
  title: string;
  lines: Line[];
}
export interface Theme {
  id: string;
  title: string;
  intro: string;
  scenes: Scene[];
}

const VOICES = "https://assets-bucket.deadlock-api.com/assets-api-res/sounds/vo";
export const voiceUrl = (audio: string): string => `${VOICES}/${audio}.mp3`;

export const THEMES: Theme[] = [
  {
    id: "salem",
    title: "Salém, duzentos anos depois",
    intro: "Vindicta morreu nos julgamentos das bruxas e voltou no primeiro Turbilhão. A família do juiz continua na ativa.",
    scenes: [
      {
        id: "punkgoat-hornet-01",
        title: "Cada um com a sua revolução",
        lines: [
          { who: "Vindicta", pt: "Billy, você grita contra os males do mundo, mas não faz nada para mudá-los.", en: "Billy, you scream at the ills of the world but you do nothing to change them.", audio: "hornet/hornet_match_start_punkgoat_hornet_convo01_01" },
          { who: "Billy", pt: "Moça, eu acordo as pessoas. Eu falo a verdade na cara do poder. E você, faz o quê, além de andar descalça pelo Central Park?", en: "Lady, I wake people up. I speak truth to power. What the hell do you do other than walk around central park barefoot.", audio: "punkgoat/punkgoat_match_start_punkgoat_hornet_convo01_02" },
          { who: "Vindicta", pt: "Estou matando, uma a uma, a linhagem de um juiz que usou o poder que tinha para condenar mulheres inocentes à morte. E, no processo, desmonto um movimento político extremista. Mas me conta, vai, como o seu palanque é importante.", en: "I'm systematically murdering the bloodline of a judge that used his power to sentence innocent women to death, and in the process am dismantling an extremist neo-political movement. But do tell me about how important your soapbox is.", audio: "hornet/hornet_match_start_punkgoat_hornet_convo01_03" },
          { who: "Billy", pt: "Ah, é… o ritual está começando.", en: "The uh… the rituals starting.", audio: "punkgoat/punkgoat_match_start_punkgoat_hornet_convo01_04" },
          { who: "Vindicta", pt: "De fato.", en: "Indeed.", audio: "hornet/hornet_match_start_punkgoat_hornet_convo01_05" },
        ],
      },
      {
        id: "kelvin-hornet-03",
        title: "Fora do tempo",
        lines: [
          { who: "Vindicta", pt: "Como está a readaptação?", en: "How are you adjusting?", audio: "hornet/hornet_match_start_kelvin_hornet_convo03_01" },
          { who: "Kelvin", pt: "É estranho voltar depois de um ano fora.", en: "It's strange returning after being gone for a year.", audio: "kelvin/kelvin_match_start_kelvin_hornet_convo03_02" },
          { who: "Vindicta", pt: "Experimente duzentos.", en: "Try 200.", audio: "hornet/hornet_match_start_kelvin_hornet_convo03_03" },
          { who: "Kelvin", pt: "Ah, eu não quis comparar, de forma alguma… Quanto tempo você levou para entender o mundo moderno?", en: "Oh, by no means was I trying to draw comparisons… how long did it take you to make sense of the modern world.", audio: "kelvin/kelvin_match_start_kelvin_hornet_convo03_04" },
          { who: "Vindicta", pt: "Bastante. Sempre me perguntam da tecnologia, mas o mais difícil mesmo foi a língua. Por um tempo me senti perdida, mas consegui achar o meu caminho e o meu propósito.", en: "A while. People always ask me about adapting to technology, but really the language was the hardest. For a while I felt lost, but I was able to find my way and my purpose.", audio: "hornet/hornet_match_start_kelvin_hornet_convo03_05" },
          { who: "Kelvin", pt: "Sede de matar não é propósito, Vindicta.", en: "A lust for murder isn't purpose Vindicta.", audio: "kelvin/kelvin_match_start_kelvin_hornet_convo03_06" },
          { who: "Vindicta", pt: "Não cabe a você dizer isso, Kelvin. Você não estava lá.", en: "That's not for you to say Kelvin. You weren't there.", audio: "hornet/hornet_match_start_kelvin_hornet_convo03_07" },
        ],
      },
      {
        id: "haze-hornet-03",
        title: "Todo o tempo do mundo",
        lines: [
          { who: "Haze", pt: "Eu pararia enquanto estivesse ganhando.", en: "I'd quit while I was ahead.", audio: "haze/haze_match_start_haze_hornet_convo03_01" },
          { who: "Vindicta", pt: "O quê?", en: "What?", audio: "hornet/hornet_match_start_haze_hornet_convo03_02" },
          { who: "Haze", pt: "Eu pararia enquanto estivesse ganhando.", en: "I'd quit while I was ahead.", audio: "haze/haze_match_start_haze_hornet_convo03_03" },
          { who: "Vindicta", pt: "Do que você está falando?", en: "What are you going on about?", audio: "hornet/hornet_match_start_haze_hornet_convo03_04" },
          { who: "Haze", pt: "Da sua guerra contra os Amigos da Humanidade. Transformar John Hathorne em mártir só vai inflamar essa gente.", en: "Your war with the Friends of Humanity. Martyring John Hathorne will galvanize them.", audio: "haze/haze_match_start_haze_hornet_convo03_05" },
          { who: "Vindicta", pt: "E, quando aparecer a próxima cobra, corto a cabeça dela também.", en: "And when the next snake appears, I'll chop off its head too", audio: "hornet/hornet_match_start_haze_hornet_convo03_06" },
          { who: "Haze", pt: "E a seguinte? E a outra depois dela?", en: "And the one after that? And the one after that?", audio: "haze/haze_match_start_haze_hornet_convo03_07" },
          { who: "Vindicta", pt: "Eu estou morta, Haze. Tenho todo o tempo do mundo.", en: "I'm dead Haze. I have all the time in the world.", audio: "hornet/hornet_match_start_haze_hornet_convo03_08" },
        ],
      },
    ],
  },
  {
    id: "trovador",
    title: "A caça ao Trovador",
    intro: "Holliday saiu de Macomb atrás de um assassino que vira um bando de corvos. Todo mundo dá a ela o mesmo conselho.",
    scenes: [
      {
        id: "drifter-astro-01",
        title: "Deixe isso para lá",
        lines: [
          { who: "Drifter", pt: "Você está atrás do Trovador, não é?", en: "You're looking for The Troubadour, right?", audio: "drifter/drifter_match_start_drifter_astro_convo01_01" },
          { who: "Holliday", pt: "Isso mesmo. Tem alguma pista para mim?", en: "That's right. You got a tip for me?", audio: "astro/astro_match_start_drifter_astro_convo01_02" },
          { who: "Drifter", pt: "Tenho: você não quer encontrá-lo.", en: "Yeah, you don't wanna find him.", audio: "drifter/drifter_match_start_drifter_astro_convo01_03" },
          { who: "Holliday", pt: "Já estou ficando cansada de ouvir isso.", en: "I'm getting real tired of people telling me that.", audio: "astro/astro_match_start_drifter_astro_convo01_04" },
          { who: "Drifter", pt: "Macomb é muito importante para você, mas para ele foi só uma diversão que vai se perder no oceano da memória. Agora, se você o encontrar… e ele souber que fisgou você? Você vai virar o passatempo dele.", en: "Macomb matters a lot to you, but to him it was just a fun time that will get lost in the ocean of memory. But if you find him… if he knows he got his hooks in you? You're going to be his hobby.", audio: "drifter/drifter_match_start_drifter_astro_convo01_05" },
          { who: "Holliday", pt: "O que isso quer dizer?", en: "What's that mean.", audio: "astro/astro_match_start_drifter_astro_convo01_06" },
          { who: "Drifter", pt: "Ah, eu não ia querer estragar a surpresa. Mas confie em mim, xerife… pelo seu próprio bem: deixe isso para lá.", en: "Oh I wouldn't want to spoil the surprise, but trust me Sheriff… for your sake. Let it go.", audio: "drifter/drifter_match_start_drifter_astro_convo01_07" },
        ],
      },
      {
        id: "astro-orion-03",
        title: "O mesmo olhar",
        lines: [
          { who: "Holliday", pt: "Eu conheço esse olhar… Quem tiraram de você?", en: "I know that look in your eyes… who did they take from you.", audio: "astro/astro_match_start_astro_orion_convo03_01" },
          { who: "Grey Talon", pt: "Meu filho. Minha nora. Meus… meus netos.", en: "My son. My daughter in law. My... my grandkids.", audio: "orion/orion_match_start_astro_orion_convo03_02" },
          { who: "Holliday", pt: "Espero que hoje nós dois encontremos paz.", en: "I hope today we both find peace.", audio: "astro/astro_match_start_astro_orion_convo03_03" },
          { who: "Grey Talon", pt: "Eu também.", en: "Indeed.", audio: "orion/orion_match_start_astro_orion_convo03_04" },
        ],
      },
      {
        id: "astro-tengu-01",
        title: "Conte até quatro",
        lines: [
          { who: "Ivy", pt: "Você fica com raiva, tipo, o tempo todo?", en: "Are you angry like, all the time?", audio: "tengu/tengu_match_start_astro_tengu_convo01_01" },
          { who: "Holliday", pt: "É difícil não ficar.", en: "It's hard not be.", audio: "astro/astro_match_start_astro_tengu_convo01_02" },
          { who: "Ivy", pt: "Sabe, minha irmã me disse que, quando eu fico brava, devo respirar fundo e contar até quatro. Nem sempre funciona, mas às vezes funciona.", en: "You know, my sister told me that when I get mad, I should take a deep breath and count to four. It doesn’t always work, but sometimes it does.", audio: "tengu/tengu_match_start_astro_tengu_convo01_03" },
          { who: "Holliday", pt: "A minha irmã está morta.", en: "My sister's dead.", audio: "astro/astro_match_start_astro_tengu_convo01_04" },
          { who: "Ivy", pt: "É, vou calar a boca agora.", en: "Yeah I'm going to shut up now.", audio: "tengu/tengu_match_start_astro_tengu_convo01_05" },
        ],
      },
    ],
  },
  {
    id: "pactos",
    title: "Oathkeeper, o preso de Lady Geist",
    intro: "Lady Geist fez um acordo com um espírito e o mantém preso. Juntando as conversas, dá para ver o tamanho do problema.",
    scenes: [
      {
        id: "ghost-orion-01",
        title: "A marca no braço",
        lines: [
          { who: "Grey Talon", pt: "Essa proteção mágica no seu braço. É impressionante.", en: "That ward on your arm. It's impressive.", audio: "orion/orion_match_start_ghost_orion_convo01_01" },
          { who: "Lady Geist", pt: "Obrigada.", en: "Thank you.", audio: "ghost/ghost_match_start_ghost_orion_convo01_02" },
          { who: "Grey Talon", pt: "Tenho certeza de que a Sociedade Baxter adoraria falar com quem a criou.", en: "I'm sure the Baxter Society would love to speak to whoever designed it.", audio: "orion/orion_match_start_ghost_orion_convo01_03" },
          { who: "Lady Geist", pt: "Ah, ele… ele morreu.", en: "Oh, he… he died.", audio: "ghost/ghost_match_start_ghost_orion_convo01_04" },
          { who: "Grey Talon", pt: "Uma pena.", en: "A pity.", audio: "orion/orion_match_start_ghost_orion_convo01_05" },
          { who: "Lady Geist", pt: "De fato.", en: "Indeed.", audio: "ghost/ghost_match_start_ghost_orion_convo01_06" },
        ],
      },
      {
        id: "ghost-orion-03",
        title: "Quem é o monstro?",
        lines: [
          { who: "Grey Talon", pt: "Sabe, você tem sorte. Se a Sociedade Baxter soubesse do seu acordo com Oathkeeper, provavelmente já teria enterrado você.", en: "You know, you're lucky. If The Baxter Society knew about your arrangement with Oathkeeper they probably would have put you in the ground.", audio: "orion/orion_match_start_ghost_orion_convo03_01" },
          { who: "Lady Geist", pt: "Não seja dramático. A Sociedade Baxter caça monstros descontrolados, não espíritos trancados a sete chaves.", en: "Don't be dramatic, the Baxter Society hunts rampaging monsters; not spirits under lock and key.", audio: "ghost/ghost_match_start_ghost_orion_convo03_02" },
          { who: "Grey Talon", pt: "O monstro descontrolado não é Oathkeeper.", en: "Oathkeeper's not the rampaging monster.", audio: "orion/orion_match_start_ghost_orion_convo03_03" },
        ],
      },
      {
        id: "gigawatt-ghost-01",
        title: "Final feliz",
        lines: [
          { who: "Seven", pt: "Vejo que você finalmente resolveu cuidar do seu problema com Oathkeeper.", en: "I see you're finally addressing your Oathkeeper problem.", audio: "gigawatt/gigawatt_match_start_gigawatt_ghost_convo01_01" },
          { who: "Lady Geist", pt: "O que você sabe sobre Oathkeeper?", en: "What do you know about Oathkeeper.", audio: "ghost/ghost_match_start_gigawatt_ghost_convo01_02" },
          { who: "Seven", pt: "Sei que pactos com o diabo raramente têm final feliz.", en: "I know that Faustian bargains rarely have happy endings.", audio: "gigawatt/gigawatt_match_start_gigawatt_ghost_convo01_03" },
        ],
      },
    ],
  },
  {
    id: "seven",
    title: "O que Seven quer",
    intro: "Ele escapou do Sussurro Perdido e matou os carcereiros. Cada conversa mostra um lado diferente do homem mais temido da cidade.",
    scenes: [
      {
        id: "chessmaster-gigawatt-03",
        title: "Xeque",
        lines: [
          { who: "Seven", pt: "Solomon, como é saber que você vai ser cúmplice da minha ascensão?", en: "Solomon, how does it feel knowing you'll be complicit in my ascension.", audio: "gigawatt/gigawatt_match_start_chessmaster_gigawatt_convo03_01" },
          { who: "Solomon", pt: "Não cabe a mim impedir você. Mas, no seu lugar, eu não me daria motivo para mudar de ideia.", en: "It's not my place to stop you. Though if I were you, I wouldn't give me a reason to change my mind.", audio: "chessmaster/chessmaster_match_start_chessmaster_gigawatt_convo03_02" },
          { who: "Seven", pt: "Você está comprometido demais com o ritual para me impedir.", en: "Your too committed with the ritual to stop me", audio: "gigawatt/gigawatt_match_start_chessmaster_gigawatt_convo03_03" },
          { who: "Solomon", pt: "E o que você acha que o Patrono vai fazer se eu sacrificar o meu desejo para cancelar o seu?", en: "And what do you think the Patron will do if I sacrifice my wish to cancel yours?", audio: "chessmaster/chessmaster_match_start_chessmaster_gigawatt_convo03_04" },
          { who: "Seven", pt: "Você não faria isso.", en: "You wouldn't.", audio: "gigawatt/gigawatt_match_start_chessmaster_gigawatt_convo03_05" },
          { who: "Solomon", pt: "Quem sabe o que vai acontecer? É isso que deixa a vida emocionante.", en: "Who knows what will happen. That's what makes life exciting.", audio: "chessmaster/chessmaster_match_start_chessmaster_gigawatt_convo03_06" },
        ],
      },
      {
        id: "artist-gigawatt-01",
        title: "Conselho de foragido",
        lines: [
          { who: "Seven", pt: "Escute, criança. Você tem uma centelha que quer mostrar ao mundo. O mundo não merece.", en: "Hear me, child. You have a spark that you wish to show the world. The world is not worth it.", audio: "gigawatt/gigawatt_match_start_artist_gigawatt_convo01_01" },
          { who: "Violet", pt: "Acho que vou levar em conta quem está dando o recado.", en: "I think I'm going to consider the messenger, here.", audio: "artist/artist_match_start_artist_gigawatt_convo01_02" },
          { who: "Seven", pt: "Deveria. E, quando fizer isso, pense no desespero que eles tinham para me apagar.", en: "You should. And when you do, consider how desperate they were to smother me.", audio: "gigawatt/gigawatt_match_start_artist_gigawatt_convo01_03" },
          { who: "Violet", pt: "O governo não dá a mínima para o que eu pinto.", en: "The government doesn't give a shit about what I paint.", audio: "artist/artist_match_start_artist_gigawatt_convo01_04" },
          { who: "Seven", pt: "Se um dia você decidir que a sua arte vai dizer algo que valha a pena, vai dar.", en: "If you ever decide to make your art say anything of worth they will.", audio: "gigawatt/gigawatt_match_start_artist_gigawatt_convo01_05" },
          { who: "Violet", pt: "Bom, se for tão importante assim para mim, eu vou querer dizer, e não me esconder no esgoto.", en: "Well if it's that important to me I'm going to want to say it, not hide in the sewer.", audio: "artist/artist_match_start_artist_gigawatt_convo01_06" },
          { who: "Seven", pt: "É justo.", en: "Fair enough", audio: "gigawatt/gigawatt_match_start_artist_gigawatt_convo01_07" },
        ],
      },
      {
        id: "familiar-gigawatt-03",
        title: "Um aviso para Rem",
        lines: [
          { who: "Seven", pt: "Criatura, escute.", en: "Creature, listen to me.", audio: "gigawatt/gigawatt_match_start_familiar_gigawatt_convo03_01" },
          { who: "Rem", pt: "Meu nome é Rem.", en: "My name's Rem.", audio: "familiar/familiar_match_start_familiar_gigawatt_convo03_02" },
          { who: "Seven", pt: "Está bem. Rem. Escute. Se o ritual falhar e você ficar por conta própria, fique longe de qualquer pessoa que mencione a CISO.", en: "Fine. Rem. Listen to me. If the ritual fails and you are on your own, stay away from anyone who mentions the OSIC.", audio: "gigawatt/gigawatt_match_start_familiar_gigawatt_convo03_03" },
          { who: "Rem", pt: "Por quê?", en: "Why?", audio: "familiar/familiar_match_start_familiar_gigawatt_convo03_04" },
          { who: "Seven", pt: "Eles não vão ajudar você a voltar para casa. Confie em mim.", en: "They will not help you get home. Trust me.", audio: "gigawatt/gigawatt_match_start_familiar_gigawatt_convo03_05" },
        ],
      },
    ],
  },
  {
    id: "desejos",
    title: "O que pedir ao Patrono",
    intro: "Quem completa o Ritual tem direito a um desejo. Nem todo mundo quer poder.",
    scenes: [
      {
        id: "unicorn-dynamo-02",
        title: "Um coração que ela sinta",
        lines: [
          { who: "Celeste", pt: "O que você está fazendo é muito romântico, professor, mas aposto que a sua esposa se importa mais com a sua segurança do que com o estado do seu corpo.", en: "What your doing is very romantic Professor, but I'm pretty sure your wife is more concerned with you being safe than she is about the state of your body.", audio: "unicorn/unicorn_match_start_unicorn_dynamo_convo02_01" },
          { who: "Dynamo", pt: "Tenho certeza de que ela diria isso.", en: "I'm sure she would say that.", audio: "dynamo/dynamo_match_start_unicorn_dynamo_convo02_02" },
          { who: "Celeste", pt: "Mas?", en: "But?", audio: "unicorn/unicorn_match_start_unicorn_dynamo_convo02_03" },
          { who: "Dynamo", pt: "Já faz anos. Ela merece um marido com um coração que ela possa sentir e um rosto que ela veja se iluminar quando ela entra na sala.", en: "It's been years. She deserves a husband with a heart she can feel and a face she can see light up when she walks in the room.", audio: "dynamo/dynamo_match_start_unicorn_dynamo_convo02_04" },
        ],
      },
      {
        id: "priest-bebop-02",
        title: "Uma prece pela senhorita Shelly",
        lines: [
          { who: "Bebop", pt: "Padre, eu não sou um homem religioso. Nem sou um homem, na verdade. Mas… o senhor faria uma prece pela senhorita Shelly?", en: "Father, I'm not a religious man. Not a man at all, really. But… would you mind saying a prayer for Miss Shelly?", audio: "bebop/bebop_match_start_priest_bebop_convo02_01" },
          { who: "Venator", pt: "Claro. Senhor, guie a mão de Bebop. Que a mira dele seja certeira, e a determinação, inabalável diante dos gritos dos inimigos… pois ele não luta por si, e sim pela vida de uma boa mulher. Amém.", en: "Of course. Lord, please guide Bebops hand. May his aim be true, and his resolve unshaken by the screams of his enemies... for he fights not for himself, but for life of a good woman. Amen.", audio: "priest/priest_match_start_priest_bebop_convo02_02" },
          { who: "Bebop", pt: "Isso foi bem mais violento do que eu esperava.", en: "That was significantly more violent than I expected.", audio: "bebop/bebop_match_start_priest_bebop_convo02_03" },
          { who: "Venator", pt: "Você tem que dizer “amém”.", en: "You're supposed to say Amen.", audio: "priest/priest_match_start_priest_bebop_convo02_04" },
          { who: "Bebop", pt: "Amém. Desculpe.", en: "Amen. Sorry.", audio: "bebop/bebop_match_start_priest_bebop_convo02_05" },
        ],
      },
      {
        id: "artist-viscous-01",
        title: "Um raio na garrafa",
        lines: [
          { who: "Viscous", pt: "Você vai pedir para ser famosa?", en: "Are you going to wish to be famous?", audio: "viscous/viscous_match_start_artist_viscous_convo01_01" },
          { who: "Violet", pt: "Não. Se eu pedisse fama, não seria mérito meu.", en: "No. If I wish for fame I wouldn't be earning it.", audio: "artist/artist_match_start_artist_viscous_convo01_02" },
          { who: "Viscous", pt: "Então por que você está fazendo isto?", en: "Then why are you doing this?", audio: "viscous/viscous_match_start_artist_viscous_convo01_03" },
          { who: "Violet", pt: "Não preciso de esmola, só de uma chance de mostrar do que sou capaz. Se as pessoas virem o meu trabalho e odiarem, não há o que fazer, mas pelo menos vou saber que fracassei por não ser boa o bastante, e não porque não consegui prender um raio numa garrafa.", en: "I don't need a handout I just need a chance to show what I can do. If people see my work and hate it, there's nothing I can do about it, but at least I'll know that I failed because I wasn't good enough, not because I wasn't able to catch lightning in a bottle.", audio: "artist/artist_match_start_artist_viscous_convo01_04" },
          { who: "Viscous", pt: "Eu não sabia que dava para prender um raio numa garrafa. Os humanos são poderosos.", en: "I didn't know you could catch lightning in a bottle. Humans are powerful.", audio: "viscous/viscous_match_start_artist_viscous_convo01_05" },
          { who: "Violet", pt: "É só um jeito de falar.", en: "It's just a saying.", audio: "artist/artist_match_start_artist_viscous_convo01_06" },
          { who: "Viscous", pt: "Assim faz mais sentido.", en: "That makes more sense.", audio: "viscous/viscous_match_start_artist_viscous_convo01_07" },
        ],
      },
      {
        id: "familiar-kelvin-03",
        title: "O caminho de casa",
        lines: [
          { who: "Rem", pt: "Eu me perdi.", en: "I'm lost.", audio: "familiar/familiar_match_start_familiar_kelvin_convo03_01" },
          { who: "Kelvin", pt: "E achou que este Ritual seria a sua passagem de volta para casa?", en: "And you thought this Ritual was your ticket home?", audio: "kelvin/kelvin_match_start_familiar_kelvin_convo03_02" },
          { who: "Rem", pt: "Bom, eu quero que a minha meio-que-mãe me ajude, mas o meio-que-pai dela vai ficar bravo com isso.", en: "Well, I want my kinda-mom to help me, but her kinda-dad is gonna get mad about it.", audio: "familiar/familiar_match_start_familiar_kelvin_convo03_03" },
          { who: "Kelvin", pt: "Família pode ser complicado. Sinto muito.", en: "Family can be complicated, I'm sorry.", audio: "kelvin/kelvin_match_start_familiar_kelvin_convo03_04" },
          { who: "Rem", pt: "Eu também. Fazer o quê, vamos lutar agora.", en: "Me too. Oh well, let's go fight now.", audio: "familiar/familiar_match_start_familiar_kelvin_convo03_05" },
        ],
      },
    ],
  },
  {
    id: "ixia",
    title: "Ixia, a terra do outro lado",
    intro: "Ixia é um lugar além do nosso mundo, belo e em guerra. Quem nasceu lá não concorda nem sobre o que isso significa.",
    scenes: [
      {
        id: "fencer-inferno-04",
        title: "A língua dos pais",
        lines: [
          { who: "Apollo", pt: "Sirosi galah, Infernus.", en: "Sirosi galah, Infernus.", audio: "fencer/fencer_match_start_fencer_inferno_convo04_01" },
          { who: "Infernus", pt: "Está tendo um derrame, filho?", en: "You having a stroke, son?", audio: "inferno/inferno_match_start_fencer_inferno_convo04_02" },
          { who: "Apollo", pt: "Você não sabe ixiano?", en: "You don't know Ixian?", audio: "fencer/fencer_match_start_fencer_inferno_convo04_03" },
          { who: "Infernus", pt: "Inglês é a única língua que os meus pais falam perto de mim.", en: "English is the only language my parents will speak around me.", audio: "inferno/inferno_match_start_fencer_inferno_convo04_04" },
          { who: "Apollo", pt: "Então eles simplesmente querem abandonar a nossa cultura?", en: "So they just want to abandon our culture?", audio: "fencer/fencer_match_start_fencer_inferno_convo04_05" },
          { who: "Infernus", pt: "Isso você teria que perguntar a eles. Só sei que, se os meus pais achassem a vida em Ixia tão boa assim, nunca teriam ido embora.", en: "You'd have to ask them. All I know is that If my parents thought living in Ixia was so great they never would've left.", audio: "inferno/inferno_match_start_fencer_inferno_convo04_06" },
        ],
      },
      {
        id: "fencer-viscous-03",
        title: "Dinâmicas complexas",
        lines: [
          { who: "Viscous", pt: "Nunca fui a Ixia. Como é lá?", en: "I've never been to Ixia, what's it like?", audio: "viscous/viscous_match_start_fencer_viscous_convo03_01" },
          { who: "Apollo", pt: "É linda.", en: "It's beautiful.", audio: "fencer/fencer_match_start_fencer_viscous_convo03_02" },
          { who: "Viscous", pt: "Então por que as pessoas estão brigando? Não deveriam estar felizes?", en: "Then why are people fighting? Shouldn't they be happy?", audio: "viscous/viscous_match_start_fencer_viscous_convo03_03" },
          { who: "Apollo", pt: "Imagino que cada pessoa daria uma resposta diferente.", en: "I imagine different people would tell you different answers.", audio: "fencer/fencer_match_start_fencer_viscous_convo03_04" },
          { who: "Viscous", pt: "E o que você acha?", en: "What do you think?", audio: "viscous/viscous_match_start_fencer_viscous_convo03_05" },
          { who: "Apollo", pt: "A minha cultura tem… dinâmicas complexas.", en: "My culture has… complex dynamics.", audio: "fencer/fencer_match_start_fencer_viscous_convo03_06" },
          { who: "Viscous", pt: "Isso não explica nada.", en: "That doesn't explain anything.", audio: "viscous/viscous_match_start_fencer_viscous_convo03_07" },
          { who: "Apollo", pt: "A minha família é da política.", en: "My family's in politics.", audio: "fencer/fencer_match_start_fencer_viscous_convo03_08" },
        ],
      },
      {
        id: "deadpack-haze-01",
        title: "Oferta de emprego",
        lines: [
          { who: "Deadman Danny", pt: "Se um dia você quiser ir para o setor privado, a Eldritch Tactical Solutions, uma excelente subsidiária das Indústrias Fairfax, está sempre atrás de agentes como você.", en: "If you ever want to go into the private sector, Eldritch Tactical Solutions, a fine subsidiary of Fairfax Industries, it's always looking for operatives like you.", audio: "deadpack/deadpack_match_start_deadpack_haze_convo01_01" },
          { who: "Haze", pt: "Não sou psicótica o bastante para trabalhar na ETS.", en: "I'm not psychotic enough to work for ETS.", audio: "haze/haze_match_start_deadpack_haze_convo01_02" },
          { who: "Deadman Danny", pt: "Haze, não deixe a difamação da imprensa manchar a sua visão de uma ótima empresa.", en: "Haze, don't let media slander color your view of a fine company.", audio: "deadpack/deadpack_match_start_deadpack_haze_convo01_03" },
          { who: "Haze", pt: "Eu já atuei em Ixia do Norte.", en: "I've operated in North Ixia.", audio: "haze/haze_match_start_deadpack_haze_convo01_04" },
          { who: "Deadman Danny", pt: "Deixa para lá, então.", en: "Never mind then.", audio: "deadpack/deadpack_match_start_deadpack_haze_convo01_05" },
        ],
      },
    ],
  },
  {
    id: "segredos",
    title: "Família, dívidas e segredos",
    intro: "Numa cidade deste tamanho, todo mundo já se conhece de algum lugar.",
    scenes: [
      {
        id: "viper-tengu-03",
        title: "Drama de família",
        lines: [
          { who: "Vyper", pt: "Ora, se não é o bichinho de estimação fiel dos Arroyo.", en: "Well if it isn't the loyal pet of the Arroyos.", audio: "viper/viper_match_start_viper_tengu_convo03_01" },
          { who: "Ivy", pt: "Vyper. Vejo que você conseguiu não levar facada na prisão.", en: "Vyper. I see you managed not to get stabbed in prison.", audio: "tengu/tengu_match_start_viper_tengu_convo03_02" },
          { who: "Vyper", pt: "Ah, não, eles me esfaquearam, mas ninguém derruba uma mulher como eu.", en: "Oh no, they stabbed me, but you a can't keep a broad like me down.", audio: "viper/viper_match_start_viper_tengu_convo03_03" },
          { who: "Ivy", pt: "O que você quer?", en: "What do you want", audio: "tengu/tengu_match_start_viper_tengu_convo03_04" },
          { who: "Vyper", pt: "Só queria saber como você se sente com a sua irmã trabalhando para a Wraith.", en: "I just wanted to know how you feel about your sister working for Wraith.", audio: "viper/viper_match_start_viper_tengu_convo03_05" },
          { who: "Ivy", pt: "Do que você está falando?", en: "What are you talking about.", audio: "tengu/tengu_match_start_viper_tengu_convo03_06" },
          { who: "Vyper", pt: "Ai, meu Deus, você não sabia! Isso é hilário.", en: "Oh my god, you didn't know this is hilarious.", audio: "viper/viper_match_start_viper_tengu_convo03_07" },
          { who: "Ivy", pt: "Do que você está falando, Vyper?", en: "What are you talking about, Vyper", audio: "tengu/tengu_match_start_viper_tengu_convo03_08" },
          { who: "Vyper", pt: "Desculpa, eu adoro ouvir um drama de família, mas só me meto se tiver testamento na jogada. Vamos, é, vamos lá atirar numas pessoas.", en: "Sorry I love hearing about family drama, but I'm not inserting myself in it unless a will's involved. Let's uh, let's go shoot some people.", audio: "viper/viper_match_start_viper_tengu_convo03_09" },
        ],
      },
      {
        id: "forge-synth-02",
        title: "Recado do pai",
        lines: [
          { who: "Pocket", pt: "Por que você está me ajudando?", en: "Why are you helping me?", audio: "synth/synth_match_start_forge_synth_convo02_01" },
          { who: "McGinnis", pt: "Você vai assumir a empresa do seu pai, e eu quero manter o meu emprego.", en: "You're gonna take over your dad's company, and I wanna keep my job.", audio: "forge/forge_match_start_forge_synth_convo02_02" },
          { who: "Pocket", pt: "É o único motivo?", en: "That the only reason?", audio: "synth/synth_match_start_forge_synth_convo02_03" },
          { who: "McGinnis", pt: "Se acha que estou com a consciência suja pelo que fiz nas Indústrias Fairfax, não estou.", en: "If you think I have a dirty conscience over what I've done at FI, I don't.", audio: "forge/forge_match_start_forge_synth_convo02_04" },
          { who: "Pocket", pt: "Maggie, você não tem consciência para sujar. Só quero saber se foi o meu pai que mandou você.", en: "Maggie, you don't have a conscience to get dirty. I just want to know if my father sent you.", audio: "synth/synth_match_start_forge_synth_convo02_05" },
          { who: "McGinnis", pt: "Claro que foi ele que me mandou.", en: "Of course he sent me.", audio: "forge/forge_match_start_forge_synth_convo02_06" },
          { who: "Pocket", pt: "Por quê?", en: "Why.", audio: "synth/synth_match_start_forge_synth_convo02_07" },
          { who: "McGinnis", pt: "Essa pergunta é para o seu pai, não para mim.", en: "That's a question for your dad, not me.", audio: "forge/forge_match_start_forge_synth_convo02_08" },
        ],
      },
      {
        id: "vampirebat-synth-03",
        title: "O noivado que morreu",
        lines: [
          { who: "Pocket", pt: "Quão constrangedor isto vai ser, Mina?", en: "How awkward is this gonna be, Mina?", audio: "synth/synth_match_start_vampirebat_synth_convo03_01" },
          { who: "Mina", pt: "Não sei. Quão constrangedor é trabalhar com a pessoa com quem você ia se casar, que você achava que tinha morrido, mas só forjou a própria morte porque é péssima e odeia o livre mercado e qualquer coisa que lembre vagamente responsabilidade?", en: "I don't know: how awkward is working with your fiancé that you thought was dead but it just turns out they faked their death because they suck and hate the free market and anything that vaguely looks like responsibility?", audio: "vampirebat/vampirebat_match_start_vampirebat_synth_convo03_02" },
          { who: "Pocket", pt: "Não fala comigo.", en: "Don't talk to me.", audio: "synth/synth_match_start_vampirebat_synth_convo03_03" },
          { who: "Mina", pt: "Tá bom.", en: "fine.", audio: "vampirebat/vampirebat_match_start_vampirebat_synth_convo03_04" },
          { who: "Pocket", pt: "Tá bom.", en: "Fine.", audio: "synth/synth_match_start_vampirebat_synth_convo03_05" },
          { who: "Mina", pt: "TÁ BOM.", en: "FINE.", audio: "vampirebat/vampirebat_match_start_vampirebat_synth_convo03_06" },
        ],
      },
    ],
  },
  {
    id: "monstros",
    title: "Monstros, e quem os enfrenta",
    intro: "Vampiros, caçadores, cadáveres costurados e um porteiro que ninguém deveria irritar.",
    scenes: [
      {
        id: "drifter-priest-01",
        title: "A exceção à regra",
        lines: [
          { who: "Venator", pt: "Quando o ritual acabar, vou cravar uma estaca no seu coração.", en: "After the ritual's complete I'm going to drive a stake in your heart.", audio: "priest/priest_match_start_drifter_priest_convo01_01" },
          { who: "Drifter", pt: "Você não é o primeiro Venator a prometer isso e, com toda a certeza, não vai ser o último.", en: "You ain't the first Venator to make that claim, and you sure as hell ain't gonna be the last.", audio: "drifter/drifter_match_start_drifter_priest_convo01_02" },
          { who: "Venator", pt: "Você nunca enfrentou um homem como eu, monstro.", en: "You've never fought a man like me before, monster.", audio: "priest/priest_match_start_drifter_priest_convo01_03" },
          { who: "Drifter", pt: "É aí que o senhor se engana, padre. Já matei centenas de homens que se achavam a exceção à regra… e vou lhe dizer: os excepcionais e os patéticos sangram até a morte do mesmo jeito.", en: "That's where you're wrong Father. I've killed hundreds of men who think they're the exception to the rule… and let me tell you: the exceptional and the pathetic bleed out just the same.", audio: "drifter/drifter_match_start_drifter_priest_convo01_04" },
        ],
      },
      {
        id: "drifter-doorman-02",
        title: "Só o porteiro",
        lines: [
          { who: "Drifter", pt: "Faça o seu trabalho, ou eu acabo com o seu hotelzinho.", en: "Do your job or I'm going to tear through your little hotel.", audio: "drifter/drifter_match_start_drifter_doorman_convo02_01" },
          { who: "The Doorman", pt: "Não, senhor, não vai.", en: "No sir, you will not.", audio: "doorman/doorman_match_start_drifter_doorman_convo02_02" },
          { who: "Drifter", pt: "Como é?", en: "Excuse me?", audio: "drifter/drifter_match_start_drifter_doorman_convo02_03" },
          { who: "The Doorman", pt: "Farei o meu trabalho porque valorizo a excelência. Mas, se fracassarmos, o senhor não colocará um pé no The Baroness nem encostará um dedo nos hóspedes, ou a sua vida imortal terá um fim inglório. Fui claro?", en: "I will do my job because I value excellence. But if we fail you will not set one foot in The Baroness nor will you lay a finger on its guests lest your immortal life meet an ignoble end. Am I clear", audio: "doorman/doorman_match_start_drifter_doorman_convo02_04" },
          { who: "Drifter", pt: "Quem diabos é você?", en: "Who the hell are you?", audio: "drifter/drifter_match_start_drifter_doorman_convo02_05" },
          { who: "The Doorman", pt: "Sou só o porteiro.", en: "I'm just the doorman.", audio: "doorman/doorman_match_start_drifter_doorman_convo02_06" },
        ],
      },
      {
        id: "baba-frank-03",
        title: "Prometa",
        lines: [
          { who: "Baba", pt: "Se serve de consolo, você é dono de si.", en: "For what it's worth, you're your own person.", audio: "baba/baba_match_start_baba_frank_convo03_01" },
          { who: "Victor", pt: "Sou um amontoado ambulante de gente morta. Não dá para estar mais longe de ser dono de si.", en: "I'm a shambling mass of dead people. I'm about the furthest thing from being my own person as someone can be.", audio: "frank/frank_match_start_baba_frank_convo03_02" },
          { who: "Baba", pt: "Todos nós somos só pedacinhos de quem veio antes.", en: "We're all just bits and pieces of everybody that came before us.", audio: "baba/baba_match_start_baba_frank_convo03_03" },
          { who: "Victor", pt: "Acho que tem uma grande diferença…", en: "I think there's a big difference...", audio: "frank/frank_match_start_baba_frank_convo03_04" },
          { who: "Baba", pt: "Talvez. Escuta, posso te dar um conselho?", en: "Maybe. Listen, can I give you some advice?", audio: "baba/baba_match_start_baba_frank_convo03_05" },
          { who: "Victor", pt: "Claro.", en: "Sure.", audio: "frank/frank_match_start_baba_frank_convo03_06" },
          { who: "Baba", pt: "Você é você. E, se um dia sentir outra alma batendo à porta desse seu corpo, me prometa que vai lutar contra ela com tudo o que tiver.", en: "You're you. And if you ever feel some other soul come knocking on that body of yours, promise me you'll fight it with everything you've got.", audio: "baba/baba_match_start_baba_frank_convo03_07" },
          { who: "Victor", pt: "Eu não…", en: "I don't-", audio: "frank/frank_match_start_baba_frank_convo03_08" },
          { who: "Baba", pt: "Prometa.", en: "Promise me.", audio: "baba/baba_match_start_baba_frank_convo03_09" },
          { who: "Victor", pt: "Tá bom, tá bom, eu prometo.", en: "Okay, okay, I promise.", audio: "frank/frank_match_start_baba_frank_convo03_10" },
        ],
      },
      {
        id: "atlas-viscous-03",
        title: "O maior mistério",
        lines: [
          { who: "Viscous", pt: "Você é detetive, né?", en: "You're a detective right?", audio: "viscous/viscous_match_start_atlas_viscous_convo03_01" },
          { who: "Abrams", pt: "Sou.", en: "Yeah.", audio: "atlas/atlas_match_start_atlas_viscous_convo03_02" },
          { who: "Viscous", pt: "Eu adoro mistérios.", en: "I love mysteries.", audio: "viscous/viscous_match_start_atlas_viscous_convo03_03" },
          { who: "Abrams", pt: "Qual é o seu favorito?", en: "What's your favorite one?", audio: "atlas/atlas_match_start_atlas_viscous_convo03_04" },
          { who: "Viscous", pt: "Quem é o Adversário e por que ele está massacrando os habitantes das profundezas?", en: "Who is The Adversary and why are they massacring the denizens of The Deep?", audio: "viscous/viscous_match_start_atlas_viscous_convo03_05" },
          { who: "Abrams", pt: "Ah. Achei que você ia dizer algo tipo “Assassinato no Expresso do Oriente”.", en: "Oh. I thought you were going to say something like \"Murder on the Orient Express\"", audio: "atlas/atlas_match_start_atlas_viscous_convo03_06" },
          { who: "Viscous", pt: "Eu não sei ler!", en: "I can't read!", audio: "viscous/viscous_match_start_atlas_viscous_convo03_07" },
        ],
      },
    ],
  },
];

/** O que cada Patrono promete a quem luta por ele, no começo da partida. */
export const PROMISES: (Line & { to: string })[] = [
  { to: "Bebop", who: "Hidden King", pt: "A medicina moderna não pode salvar a senhorita Shelly, Bebop… mas o Hidden King pode. Invoque-o.", en: "Modern medicine can't save Miss Shelly, Bebop… but The Hidden King can. Summon him.", audio: "announcer/male_patron/patron_male_ally_bebop_start_05" },
  { to: "Paige", who: "Archmother", pt: "O seu irmão está em apuros, Paige. As suas palavras não puderam salvá-lo, mas hoje as suas ações podem. Invoque a Archmother.", en: "Your brother is in trouble, Paige. But while your words couldn't save him, today your actions can. Summon The Archmother.", audio: "announcer/female_patron/patron_female_ally_bookworm_start_01" },
  { to: "Infernus", who: "Hidden King", pt: "Hank está em apuros, Infernus, e só você tem o poder de salvá-lo.", en: "Hank is in trouble, Infernus, and you alone have the power to save him.", audio: "announcer/male_patron/patron_male_ally_inferno_start_02" },
  { to: "Seven", who: "Archmother", pt: "Primeiro, o seu destino lhe foi negado. Depois, quem você amava tentou roubá-lo para si. Mas agora, com a ajuda da Archmother, ele finalmente pode ser seu.", en: "First your destiny was denied to you. Then your lover tried to steal it for themselves. But now with The Archmother's help, it can finally be yours.", audio: "announcer/female_patron/patron_female_ally_gigawatt_start_05" },
  { to: "Lady Geist", who: "Hidden King", pt: "O tempo está acabando, Lady Geist. Invoque o Hidden King antes que Oathkeeper se liberte.", en: "Time is running out, Lady Geist. Summon The Hidden King before Oathkeeper breaks free.", audio: "announcer/male_patron/patron_male_ally_ghost_start_02" },
  { to: "Warden", who: "Archmother", pt: "Sei que você odeia a Archmother, Warden, mas hoje ela não é sua inimiga… ela é o caminho que levará você a destruir o Hidden King de uma vez por todas.", en: "I know you hate The Archmother Warden, but today she is not your enemy… she is the path that will lead you to destroying The Hidden King once and for all.", audio: "announcer/female_patron/patron_female_ally_warden_start_05" },
  { to: "Venator", who: "Hidden King", pt: "Padre Quinn, sei que o senhor não morre de amores pelo Hidden King. Mas a Archmother é uma tirana… e juntos vamos libertar a cidade das garras dela.", en: "Father Quinn, I know you have no love for The Hidden King. But The Archmother is a tyrant… and together we will free the city from her grasp.", audio: "announcer/male_patron/patron_male_ally_priest_start_01" },
  { to: "Baba", who: "Archmother", pt: "Cinquenta anos você esperou por este momento. Sempre foi o seu destino completar este Ritual, Baba.", en: "Fifty years you have waited for this moment. You were always meant to complete this Ritual, Baba.", audio: "announcer/female_patron/patron_female_ally_baba_start_02" },
];

/** Manchetes gritadas pelo jornaleiro do New York Oracle. */
export const HEADLINES: Line[] = [
  { who: "The New York Oracle", pt: "Uma vez, um eclipse mudou o mundo… quem sabe o que o evento celeste de hoje vai trazer?", en: "Once, an eclipse changed the world… who knows what today's celestial event will bring.", audio: "newscaster/newscaster_headline_03" },
  { who: "The New York Oracle", pt: "Agitador político? Ou fundador de uma nova inquisição? Leia a nossa entrevista exclusiva com John Hathorne e decida por conta própria.", en: "Politicial firebrand? Or founder of a new inquisition? Read our exlusive interview with John Hathorne and decide for yourself", audio: "newscaster/newscaster_headline_36" },
  { who: "The New York Oracle", pt: "Um bando de corvos que pode ser o infame assassino em série conhecido como “O Trovador” foi visto hoje voando sobre Champaign-Urbana… Estaria ele a caminho de Nova Iorque?", en: "A murder of crows suspected to be the infamous serial killer known as \"The Troubador\" was spotted flying over Champaign-Urbana today… could he be flying to New York?", audio: "newscaster/newscaster_headline_45" },
  { who: "The New York Oracle", pt: "A embaixadora dos Djinn, Nashala Dion, chegou a Nova Iorque enquanto as negociações continuam. Mas será que o governo dos Estados Unidos aceita mesmo vender o Wyoming? Para ler esta e outras histórias, compre o New York Oracle.", en: "Djinn ambassador Nashala Dion has arrived in New York as negotions continue. But is the US Government really OK with selling Wyoming? For this story and more, pick up the New York Oracle", audio: "newscaster/newscaster_headline_51" },
  { who: "The New York Oracle", pt: "A semana que vem marca os 5 anos da entrada oficial de Ixia do Sul nos Estados Unidos como 52º estado. Veja na edição de hoje do New York Oracle como as pessoas pretendem comemorar pelo país.", en: "Next week will mark the 5 year anniversary of South Ixia officially joining the United States as it's 52nd state - see how folks are planning to celebrate across the country in today's edition of The New York Oracle", audio: "newscaster/newscaster_headline_63" },
  { who: "The New York Oracle", pt: "Disseram que o Sussurro Perdido era impenetrável… mas há alguma verdade no boato de que um detento perigoso escapou? O New York Oracle investiga.", en: "We were told that Lost Whisper was impregnable… but is there any truth to the rumor that a dangerous inmate escaped? The New York Oracle investigates.", audio: "newscaster/newscaster_headline_67" },
];
