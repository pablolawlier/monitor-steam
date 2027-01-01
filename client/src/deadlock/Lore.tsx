// Lore: o mundo do Deadlock, resumido a partir das histórias dos heróis
// (`description.lore` da API comunitária). Texto fixo: a API não tem uma
// história geral do jogo.

import { lazy, Suspense, type ReactNode } from "react";
import patronsUrl from "../assets/deadlock-poster.jpg";
import { Link, useRoute } from "../router";
import { Message, Tabs, deadlockPath, heroPath } from "./parts";

const Dialogues = lazy(() => import("./Dialogues").then((m) => ({ default: m.Dialogues })));

function Hero({ name }: { name: string }) {
  return <Link to={heroPath({ name })} className="link">{name}</Link>;
}

/**
 * Em tela grande a página tem duas colunas; em monitor largo, três.
 * `wide="all"` ocupa a linha inteira nas duas; `wide="two"`, só na de duas.
 */
const WIDE = {
  all: { section: "xl:col-span-full", text: "gap-12 xl:columns-2 3xl:columns-3 xl:[&>p]:break-inside-avoid" },
  two: { section: "xl:col-span-full 3xl:col-span-1", text: "gap-12 xl:columns-2 3xl:columns-1 xl:[&>p]:break-inside-avoid" },
};

function Chapter({ title, wide, children }: { title: string; wide?: keyof typeof WIDE; children: ReactNode }) {
  return (
    <section className={wide && WIDE[wide].section}>
      <h3 className="heading mb-3 text-[var(--text)]">{title}</h3>
      <div className={`space-y-3 ${wide ? WIDE[wide].text : ""}`}>{children}</div>
    </section>
  );
}

const FACTIONS: { name: string; text: ReactNode }[] = [
  { name: "Indústrias Fairfax", text: <>Gigante de tecnologia militar, onde <Hero name="McGinnis" /> chefia a pesquisa. Alguém tentou matar <Hero name="Pocket" />, a primeira pessoa na linha de sucessão.</> },
  { name: "CISO", text: <>A Comissão de Investigação e Segurança Oculta, agência secreta que protege o país. <Hero name="Haze" /> trabalha nela invadindo sonhos.</> },
  { name: "Sociedade Baxter", text: <>Ordem internacional de caçadores de monstros. <Hero name="Grey Talon" /> ajudou a fundá-la, <Hero name="Shiv" /> é membro e <Hero name="Calico" /> a trocou pela vida de assassina de aluguel.</> },
  { name: "Venadores de São Bento", text: <>Caçadores sancionados pelo Vaticano, que enviaram <Hero name="Venator" /> à cidade.</> },
  { name: "Amigos da Humanidade", text: <>Uma nova inquisição, formada pelos descendentes do algoz de <Hero name="Vindicta" />.</> },
  { name: "Paradox", text: <>Quadrilha de mascarados que rouba os alvos mais intocáveis. Todo membro usa o mesmo nome: <Hero name="Paradox" />.</> },
];

export function Lore() {
  const talking = useRoute().params.get("ver") === "dialogos";
  return (
    <article className="space-y-8">
      <header
        className="cut-bottom -mx-4 -mt-4 flex min-h-72 items-end bg-cover bg-[position:50%_5%] px-4 pb-14 pt-8 sm:mx-0 sm:mt-0 sm:min-h-96 sm:px-8 3xl:min-h-[32rem] 3xl:bg-[position:50%_1%]"
        style={{ backgroundImage: `linear-gradient(to top, rgb(8 25 29 / 0.92) 15%, rgb(8 25 29 / 0.15) 75%), url(${patronsUrl})` }}
      >
        <div className="max-w-2xl">
          <h2 className="title text-[var(--text)]">A Maçã Amaldiçoada</h2>
          <p className="mt-2 text-lg text-[var(--text)]">O mundo do Deadlock, contado pelas histórias dos heróis.</p>
        </div>
      </header>

      <Tabs
        label="Partes da Lore"
        items={[
          { to: deadlockPath("/deadlock/lore"), text: "O mundo", active: !talking },
          { to: deadlockPath("/deadlock/lore", { ver: "dialogos" }), text: "Diálogos", active: talking },
        ]}
      />

      {talking ? <Suspense fallback={<Message>Abrindo os diálogos…</Message>}><Dialogues /></Suspense> : <World />}
    </article>
  );
}

function World() {
  return (
    <div className="grid max-w-[68ch] gap-x-12 gap-y-10 text-base leading-relaxed xl:max-w-none xl:grid-cols-2 3xl:grid-cols-3 text-[var(--text)]">
      <Chapter title="O Turbilhão">
        <p>
          Muita gente acredita que o sobrenatural chegou ao mundo há 50 anos. Não é verdade: ele sempre esteve por
          trás do folclore, e famílias como a de <Hero name="Warden" /> passaram gerações se preparando para
          enfrentá-lo.
        </p>
        <p>
          O que mudou foi o <strong>primeiro Turbilhão</strong>, o evento que revelou o sobrenatural ao público. Um
          portal se abriu no Central Park. Espíritos voltaram ao plano mortal, como o de <Hero name="Vindicta" />,
          vítima dos julgamentos das bruxas de Salém.
        </p>
      </Chapter>

      <Chapter title="O novo mundo">
        <p>
          A magia virou parte da vida, da lei e da guerra. Governos criaram regras para o seu uso e trancaram os
          ocultistas mais perigosos no Sussurro Perdido, a masmorra onde <Hero name="Seven" /> esteve preso até rir
          da própria execução e escapar.
        </p>
        <p>
          Videntes passaram a prever ameaças com décadas de antecedência, e muitas guerras foram evitadas. Outras só
          mudaram de forma e hoje são travadas por empresas militares paranormais. No Império Soviético, quem governa
          é o fantasma de Catarina, a Grande.
        </p>
      </Chapter>

      <Chapter title="Nova Iorque" wide="two">
        <p>
          A cidade ganhou o apelido de <strong>Maçã Amaldiçoada</strong>. Nela, <Hero name="Infernus" />, uma
          criatura de outra dimensão que domina o fogo, trabalha em um bar. A unicórnio <Hero name="Celeste" /> se
          esconde à vista de todos no circo de Coney Island. <Hero name="Mina" />, vampira novata, quer ser
          Viscondessa. E o casal de fantasmas <Hero name="Sinclair" /> continua brigando depois da morte.
        </p>
        <p>
          No subsolo, os Tuneleiros de <Hero name="Mo & Krill" /> levam mercadoria ilegal de um bairro a outro, e
          o <Hero name="Rat King" /> planeja tomar Long Island.
        </p>
      </Chapter>

      <Chapter title="Quem disputa o poder" wide="all">
        <dl className="border-b border-[var(--border)]">
          {FACTIONS.map((f) => (
            <div key={f.name} className="break-inside-avoid border-t border-[var(--border)] py-3 sm:grid sm:grid-cols-[13rem_1fr] sm:gap-4 xl:block">
              <dt className="font-extrabold">{f.name}</dt>
              <dd className="text-[var(--dim)]">{f.text}</dd>
            </div>
          ))}
        </dl>
      </Chapter>

      <Chapter title="Os Patronos e o Ritual" wide="all">
        <p>
          Além do nosso mundo existem os <strong>Patronos</strong>. Há quem queira invocá-los, cada um pelo seu
          motivo. <Hero name="Viscous" /> quer proteger o oceano do Adversário, um predador que aterroriza as
          profundezas. <Hero name="Rat King" /> quer garantir a sua conquista. <Hero name="Violet" /> recorreu ao{" "}
          <strong>Ritual</strong> pela chance de mostrar a sua arte ao mundo.
        </p>
        <p>
          Outros querem impedir. <Hero name="Warden" /> foi treinado desde cedo com um único objetivo: não deixar os
          Patronos entrarem no nosso mundo.
        </p>
        <p>
          Enquanto isso, gente em busca de poder chega à cidade. E <Hero name="Baba" />, no seu banco do Central
          Park, não vai ficar sentada vendo Manhattan ser destruída.
        </p>
      </Chapter>

      <p className="border-t border-[var(--border)] pt-4 text-sm xl:col-span-full text-[var(--dim)]">
        Resumo feito pelo Monitor Steam a partir das histórias dos heróis, não um texto oficial. Uma ligação é
        interpretação nossa: que o Turbilhão, o portal do Central Park e os “50 anos” são o mesmo evento.
      </p>
    </div>
  );
}
