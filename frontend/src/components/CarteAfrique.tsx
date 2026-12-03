import { useRef, useState } from "react";
import { PAYS_AFRIQUE, VIEW_BOX } from "../data/afrique";

/**
 * La carte des marchés du groupe.
 *
 * Le continent entier est dessiné, mais seuls les pays où nous sommes
 * présents sont coloriés. Le gris des autres n'est pas décoratif : il donne
 * l'échelle de ce qui reste à prendre, qu'une liste de huit pays ne montre
 * pas.
 *
 * L'intensité suit le chiffre d'affaires, du plus clair au plus soutenu. Une
 * teinte unique par pays aurait demandé une légende de huit couleurs sans
 * rien dire de plus ; une échelle d'une seule teinte se lit sans légende.
 *
 * La couleur ne porte jamais l'information seule : chaque pays présent a un
 * repère visible, son nom et ses chiffres s'affichent au survol, et le
 * tableau du tableau de bord dit la même chose en lettres.
 */

export type MarcheCarte = {
  iso: string;
  nom: string;
  clients: number;
  ca: number;
  benefice: number;
  nbVentes: number;
  nbCommerciaux: number;
};

/** Cinq paliers : assez pour hiérarchiser, trop peu pour faire un dégradé
    qu'on tenterait de lire au pixel près. */
const PALIERS = 5;

export default function CarteAfrique({
  marches,
  selection,
  onSurvol,
  onChoix,
  chiffreDe,
  bulleDe,
  titre,
}: {
  marches: MarcheCarte[];
  /** Pays mis en avant, par exemple celui de la ligne survolée ailleurs. */
  selection?: string | null;
  onSurvol?: (marche: MarcheCarte | null) => void;
  onChoix: (marche: MarcheCarte) => void;
  /** Le chiffre affiché à droite de chaque nom dans la liste. */
  chiffreDe: (marche: MarcheCarte) => { texte: string; muet?: boolean; titre?: string };
  /** Le contenu de l'infobulle. Fourni par l'appelant parce que lui seul a
      les traductions et les formats de montant de la langue courante. */
  bulleDe: (marche: MarcheCarte) => React.ReactNode;
  /** Description de la carte pour les lecteurs d'écran. */
  titre: string;
}) {
  const [survole, setSurvole] = useState<string | null>(null);
  const [bulle, setBulle] = useState<{ x: number; y: number } | null>(null);
  const cadre = useRef<HTMLDivElement>(null);

  const parIso = new Map(marches.map((m) => [m.iso, m]));

  /* Les paliers suivent le rang et non le montant.

     Le chiffre d'affaires de nos marchés va de trois cent mille à cent
     millions : une échelle proportionnelle donnait la teinte la plus claire à
     six pays sur huit, et la carte ne distinguait plus rien en dessous du
     deuxième. Le rang répartit les huit sur les cinq paliers, au prix de ne
     plus pouvoir lire un rapport de grandeur dans la couleur. C'est un prix
     acceptable : le montant exact est écrit à côté du nom, et ce qu'on
     demande à la couleur est de hiérarchiser, pas de mesurer. */
  const ordre = [...marches].sort((a, b) => b.ca - a.ca).map((m) => m.iso);

  function palier(m: MarcheCarte): number {
    /* Un pays présent sans vente garde le palier le plus clair plutôt que le
       gris des absents : il est à nous, il n'a simplement rien produit. */
    if (m.ca <= 0) return 1;
    const i = ordre.indexOf(m.iso);
    const place = Math.ceil(((i + 1) / Math.max(1, ordre.length)) * PALIERS);
    return Math.max(1, Math.min(PALIERS, PALIERS + 1 - place));
  }

  function suivre(e: React.MouseEvent) {
    const r = cadre.current?.getBoundingClientRect();
    if (!r) return;
    setBulle({ x: e.clientX - r.left, y: e.clientY - r.top });
  }

  function entrer(m: MarcheCarte, e: React.MouseEvent) {
    setSurvole(m.iso);
    suivre(e);
    onSurvol?.(m);
  }

  function sortir() {
    setSurvole(null);
    setBulle(null);
    onSurvol?.(null);
  }

  const actif = survole ?? selection ?? null;
  const marcheActif = actif === null ? null : (parIso.get(actif) ?? null);

  return (
    <div className="carte-afrique" ref={cadre} onMouseLeave={sortir}>
      <div className="carte-liste">
        {marches.map((m) => {
          const c = chiffreDe(m);
          return (
            <button
              type="button"
              key={m.iso}
              className={`carte-ligne${actif === m.iso ? " on" : ""}`}
              onMouseEnter={() => {
                setSurvole(m.iso);
                onSurvol?.(m);
              }}
              onMouseLeave={() => {
                setSurvole(null);
                onSurvol?.(null);
              }}
              onFocus={() => {
                setSurvole(m.iso);
                onSurvol?.(m);
              }}
              onBlur={sortir}
              onClick={() => onChoix(m)}
            >
              <span className="carte-puce" data-palier={palier(m)} aria-hidden />
              <span className="carte-ligne-nom" title={m.nom}>
                {m.nom}
              </span>
              <span className={`carte-ligne-ca${c.muet ? " muet" : ""}`} title={c.titre}>
                {c.texte}
              </span>
            </button>
          );
        })}
      </div>

      <svg viewBox={VIEW_BOX} className="carte-svg" role="group" aria-label={titre}>
        {PAYS_AFRIQUE.map((p) => {
          const m = parIso.get(p.id);
          if (!m) {
            return (
              <path key={p.id} d={p.d} className="carte-pays carte-pays-absent" aria-hidden />
            );
          }
          return (
            <path
              key={p.id}
              d={p.d}
              className={`carte-pays carte-pays-present${actif === p.id ? " on" : ""}`}
              data-palier={palier(m)}
              tabIndex={0}
              role="button"
              aria-label={m.nom}
              onMouseEnter={(e) => entrer(m, e)}
              onMouseMove={suivre}
              onFocus={() => {
                setSurvole(p.id);
                onSurvol?.(m);
              }}
              onBlur={sortir}
              onClick={() => onChoix(m)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onChoix(m);
                }
              }}
            />
          );
        })}

      </svg>

      {marcheActif && bulle && (
        <div
          className="carte-bulle"
          style={{ left: bulle.x, top: bulle.y }}
          role="status"
          aria-live="polite"
        >
          {bulleDe(marcheActif)}
        </div>
      )}
    </div>
  );
}
