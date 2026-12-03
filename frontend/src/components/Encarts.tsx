import type { ComponentType, ReactNode } from "react";

/**
 * Les encarts d'état des tableaux de bord.
 *
 * Un chiffre, son intitulé, une ligne de contexte, et un ton qui dit comment
 * le lire. Pas de jauge : une barre de progression à côté d'un pourcentage
 * affiche deux fois la même chose, et le chiffre se lit plus vite.
 *
 * Partagés entre les écrans plutôt que recopiés : la file des cotations et le
 * pilotage commercial montraient les mêmes états avec deux implémentations,
 * et deux copies finissent toujours par diverger.
 *
 * Le ton ne porte jamais l'information seul. L'intitulé le dit en toutes
 * lettres et l'icône le redouble, parce qu'un lecteur daltonien ne distingue
 * pas l'ambre du vert.
 */
export type TonEncart = "ambre" | "vert" | "rouge" | "bleu" | "neutre";

/**
 * La pastille du pied : un second chiffre, qualifie.
 *
 * Elle porte ce qui juge la valeur plutot que ce qui la decrit : un taux
 * d'atteinte, une variation. Le sens dessine la fleche ; sans lui la pastille
 * reste un simple chiffre colore, ce qui convient a un taux qui ne monte ni
 * ne descend.
 */
export type PuceEncart = {
  texte: string;
  ton: "vert" | "rouge" | "ambre" | "neutre";
  sens?: "hausse" | "baisse";
  titre?: string;
};

export type Encart = {
  /** Identifiant stable, et clé de rendu. */
  cle: string;
  ton: TonEncart;
  label: string;
  /** Déjà formaté par l'appelant : lui seul sait si c'est un montant, un
      compte ou un taux, et le formatage dépend de la langue.

      Absent, la carte ne porte pas de chiffre unique : c'est le cas d'un
      classement, dont la substance est la liste elle-même. Lui inventer un
      grand nombre en tête obligerait à choisir entre le total, qui ne dit
      rien, et le premier, qui redirait la ligne juste en dessous. */
  valeur?: string;
  /** Valeur exacte en infobulle, quand l'affichage est abrégé. */
  titre?: string;
  note?: string;
  icone: ComponentType<{ size?: number }>;
  /** Renseigné, l'encart devient un bouton qui filtre ce qu'il compte. */
  onClick?: () => void;
  actif?: boolean;
  /** Complément sous la note : un classement court, une invite à ouvrir. Il
      ne remplace pas le chiffre, il dit de quoi celui-ci est fait. */
  apres?: ReactNode;
  /** Pastille de droite, sur la ligne de la note. */
  puce?: PuceEncart;
};

function Contenu({ e }: { e: Encart }) {
  const Icone = e.icone;
  return (
    <>
      {/* Le bandeau nomme, le corps chiffre. Deux zones plutot qu'une seule
          colonne : l'intitule cesse d'etre une ligne grise au-dessus du nombre
          et devient l'en-tete de la carte, ce qui laisse au chiffre tout le
          blanc du corps. */}
      <span className="encart-bandeau">
        <Icone size={17} />
        <span className="encart-label">{e.label}</span>
      </span>
      <span className="encart-corps">
        {/* Le corps suit la longueur : « 192,3 M XAF » passait a la ligne au
            corps prevu pour « 93% », et un montant coupe en deux ne se lit
            plus comme un nombre. */}
        {e.valeur !== undefined && (
          <span className="encart-valeur" data-long={e.valeur.length > 7} title={e.titre}>
            {e.valeur}
          </span>
        )}
        {(e.note !== undefined || e.puce) && (
          <span className="encart-pied" data-seul={e.valeur === undefined}>
            <span className="encart-note">{e.note}</span>
            {e.puce && (
              <span className={`encart-puce encart-puce-${e.puce.ton}`} title={e.puce.titre}>
                {e.puce.sens && (
                  <span aria-hidden className="encart-puce-fleche">
                    {e.puce.sens === "hausse" ? "↑" : "↓"}
                  </span>
                )}
                {e.puce.texte}
              </span>
            )}
          </span>
        )}
        {e.apres}
      </span>
    </>
  );
}

export default function Encarts({ encarts }: { encarts: Encart[] }) {
  return (
    <div className="encarts" data-nombre={encarts.length}>
      {encarts.map((e) =>
        e.onClick ? (
          <button
            type="button"
            key={e.cle}
            className={`encart encart-${e.ton}${e.actif ? " actif" : ""}`}
            aria-pressed={e.actif ?? false}
            onClick={e.onClick}
          >
            <Contenu e={e} />
          </button>
        ) : (
          <div key={e.cle} className={`encart encart-${e.ton}`}>
            <Contenu e={e} />
          </div>
        )
      )}
    </div>
  );
}
