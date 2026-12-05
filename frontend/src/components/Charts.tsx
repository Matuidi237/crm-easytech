import { useState } from "react";
import type { Repartition } from "../api";
import { useLangue } from "../i18n";

/* Rampe ordinale centrée sur le bleu du logo, définie une seule fois dans styles.css
   (tokens --viz-*). Le plus grand segment porte le pas le plus sombre ; la traîne
   passe en gris neutre. */
const RAMP = ["var(--viz-1)", "var(--viz-2)", "var(--viz-3)", "var(--viz-4)", "var(--viz-5)"];
const REST = "var(--viz-rest)";

type Tip = { x: number; y: number; title: string; detail: string } | null;

function Tooltip({ tip }: { tip: Tip }) {
  if (!tip) return null;
  return (
    <div className="viz-tip" style={{ left: tip.x, top: tip.y }}>
      <b>{tip.title}</b>
      <br />
      {tip.detail}
    </div>
  );
}

/* « libelleReste » porte le libellé du repli, traduit par l'appelant : ce
   module ne connaît pas la langue de la page qui l'affiche. */
export function foldTail(data: Repartition[], keep: number, libelleReste = "Autres"): Repartition[] {
  if (data.length <= keep) return data;
  const reste = data.slice(keep).reduce((s, d) => s + d.count, 0);
  const head = data.slice(0, keep);
  return reste > 0 ? [...head, { label: libelleReste, count: reste }] : head;
}

/* ----------------------------------------------------------- Courbe */

export type PointCourbe = { mois: string; libelle: string; ca: number; benefice: number; nbVentes: number };

/* Deux séries, deux teintes de familles différentes et non deux pas du même
   bleu : les courbes se croisent et se superposent, là où des barres restent
   côte à côte. Paire vérifiée au validateur de palette, écart 27,5 en vision
   normale et 23,2 en protanopie. La couleur suit la série, jamais sa valeur. */
const SERIE_CA = "#1f86c8";
const SERIE_BENEFICE = "#c07a00";

/** Géométrie du tracé, en unités du viewBox. */
const G = { w: 720, h: 230, hautMarge: 16, basMarge: 26, gaucheMarge: 8, droiteMarge: 8 };

/* Place réservée aux graduations quand la courbe en porte. Les lignes de repère
   sans valeur écrite situent les points les uns par rapport aux autres mais ne
   disent pas combien : la courbe se lit alors en relief, pas en montants. */
const MARGE_GRADUATIONS = 58;

/**
 * Évolution mensuelle en courbes, façon cours de change.
 *
 * Deux lignes sur un seul axe : chiffre d'affaires et bénéfice partagent
 * l'unité, ce qui interdit le double axe et rend la comparaison honnête. Un
 * second axe ferait se croiser des courbes qui ne se comparent pas, et c'est
 * l'erreur de lecture la plus coûteuse d'un graphique.
 *
 * Le repère suit le curseur et désigne un mois entier : viser un point de
 * quelques pixels sur une courbe est un exercice d'adresse, pas de lecture.
 *
 * « formatValeur » écrit les montants en face des lignes de repère. Sans elle,
 * la courbe dit seulement qu'un mois est plus haut qu'un autre, et il faut
 * survoler pour savoir de combien. L'appelant la fournit parce que lui seul
 * connaît l'unité et la langue de la page.
 */
export function CourbeEvolution({
  points,
  formatValeur,
}: {
  points: PointCourbe[];
  formatValeur?: (valeur: number) => string;
}) {
  const { t, nombre } = useLangue();
  const [actif, setActif] = useState<number | null>(null);
  const [tip, setTip] = useState<Tip>(null);

  if (points.length === 0) return null;

  const gaucheMarge = formatValeur ? MARGE_GRADUATIONS : G.gaucheMarge;

  /* Échelle commune aux deux séries, bornée à zéro : une ligne de base
     flottante exagère les variations, ce qui est précisément le reproche fait
     aux graphiques tronqués. */
  const max = Math.max(1, ...points.map((p) => Math.max(p.ca, p.benefice)));
  const utileH = G.h - G.hautMarge - G.basMarge;
  const utileW = G.w - gaucheMarge - G.droiteMarge;
  const pasX = points.length > 1 ? utileW / (points.length - 1) : 0;

  const x = (i: number) => gaucheMarge + i * pasX;
  const y = (v: number) => G.hautMarge + utileH - (v / max) * utileH;

  /**
   * Tracé lissé en cubiques monotones (Fritsch-Carlson).
   *
   * Une ligne brisée donne des angles là où l'activité est continue. Mais une
   * spline ordinaire dépasse : entre un mois à zéro et un mois à cinq
   * millions, elle passe sous zéro, et une courbe qui descend sous l'axe
   * raconte un chiffre d'affaires négatif qui n'a jamais existé. La contrainte
   * de monotonie l'interdit : la courbe ne peut pas sortir de l'intervalle de
   * ses deux points voisins.
   */
  const chemin = (cle: "ca" | "benefice") => {
    const n = points.length;
    if (n === 0) return "";
    const px = points.map((_, i) => x(i));
    const py = points.map((p) => y(p[cle]));
    if (n === 1) return `M${px[0].toFixed(1)},${py[0].toFixed(1)}`;

    // Pentes des segments, puis tangentes à chaque point.
    const pentes: number[] = [];
    for (let i = 0; i < n - 1; i++) pentes.push((py[i + 1] - py[i]) / (px[i + 1] - px[i]));

    const tangentes: number[] = new Array(n);
    tangentes[0] = pentes[0];
    tangentes[n - 1] = pentes[n - 2];
    for (let i = 1; i < n - 1; i++) {
      /* Un extremum local garde une tangente nulle : c'est ce qui empêche la
         courbe de déborder au-delà du creux ou du sommet. */
      tangentes[i] = pentes[i - 1] * pentes[i] <= 0 ? 0 : (pentes[i - 1] + pentes[i]) / 2;
    }

    // Puis on borne les tangentes pour rester dans l'intervalle des voisins.
    for (let i = 0; i < n - 1; i++) {
      if (pentes[i] === 0) {
        tangentes[i] = 0;
        tangentes[i + 1] = 0;
        continue;
      }
      const a = tangentes[i] / pentes[i];
      const b = tangentes[i + 1] / pentes[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        tangentes[i] = ((3 / h) * a) * pentes[i];
        tangentes[i + 1] = ((3 / h) * b) * pentes[i];
      }
    }

    let d = `M${px[0].toFixed(1)},${py[0].toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const dx = px[i + 1] - px[i];
      const c1x = px[i] + dx / 3;
      const c1y = py[i] + (tangentes[i] * dx) / 3;
      const c2x = px[i + 1] - dx / 3;
      const c2y = py[i + 1] - (tangentes[i + 1] * dx) / 3;
      d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${px[i + 1].toFixed(1)},${py[i + 1].toFixed(1)}`;
    }
    return d;
  };

  // Quatre lignes de repère : assez pour situer, assez peu pour rester discret.
  const paliers = [0, 0.25, 0.5, 0.75, 1].map((f) => ({ f, valeur: max * f }));

  function survol(e: React.MouseEvent<SVGRectElement>) {
    const boite = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - boite.left) / boite.width;
    const i = Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1))));
    const p = points[i];
    setActif(i);
    setTip({
      x: e.clientX,
      y: e.clientY,
      title: p.libelle,
      detail:
        p.nbVentes === 0
          ? t("dg.moisSansVente")
          : t("dg.moisDetail", { ca: nombre(p.ca), benefice: nombre(p.benefice), n: nombre(p.nbVentes) }),
    });
  }

  return (
    <>
      <div className="courbe">
        <svg viewBox={`0 0 ${G.w} ${G.h}`} className="courbe-svg" role="img" aria-label={t("dg.evolutionTitre")}>
          {paliers.map((p) => (
            <g key={p.f}>
              <line
                x1={gaucheMarge}
                x2={G.w - G.droiteMarge}
                y1={y(p.valeur)}
                y2={y(p.valeur)}
                className="courbe-grille"
              />
              {/* La graduation est posée au-dessus de sa ligne et non centrée
                  dessus : centrée, celle du bas sortirait du cadre et celle du
                  haut mordrait sur le titre de la carte. */}
              {formatValeur && (
                <text x={gaucheMarge - 10} y={y(p.valeur) - 4} className="courbe-valeur" textAnchor="end">
                  {formatValeur(p.valeur)}
                </text>
              )}
            </g>
          ))}

          {/* Le repère vertical passe sous les tracés : au-dessus, il couperait
              les courbes qu'il sert à lire. */}
          {actif !== null && (
            <line x1={x(actif)} x2={x(actif)} y1={G.hautMarge} y2={G.hautMarge + utileH} className="courbe-repere" />
          )}

          <path d={chemin("ca")} className="courbe-trace" style={{ stroke: SERIE_CA }} />
          <path d={chemin("benefice")} className="courbe-trace" style={{ stroke: SERIE_BENEFICE }} />

          {actif !== null && (
            <>
              {/* Anneau de surface autour du point : sans lui, deux marqueurs
                  superposés se confondent en une tache unique. */}
              <circle cx={x(actif)} cy={y(points[actif].ca)} r={5} className="courbe-point" style={{ fill: SERIE_CA }} />
              <circle
                cx={x(actif)}
                cy={y(points[actif].benefice)}
                r={5}
                className="courbe-point"
                style={{ fill: SERIE_BENEFICE }}
              />
            </>
          )}

          {points.map((p, i) => (
            <text key={p.mois} x={x(i)} y={G.h - 8} className="courbe-mois" textAnchor="middle">
              {p.libelle}
            </text>
          ))}

          {/* Posé sur la seule zone des tracés, graduations exclues : le survol
              convertit une position en indice de mois, et compter la colonne des
              montants dans la largeur décalerait la lecture d'un demi-mois. */}
          <rect
            x={gaucheMarge}
            y={0}
            width={utileW}
            height={G.h}
            fill="transparent"
            onMouseMove={survol}
            onMouseLeave={() => {
              setActif(null);
              setTip(null);
            }}
          />
        </svg>
      </div>

      <div className="legend legend-inline">
        <div className="legend-item">
          <span className="legend-dot" style={{ background: SERIE_CA }} />
          <span className="legend-name">{t("dg.legendeCa")}</span>
        </div>
        <div className="legend-item">
          <span className="legend-dot" style={{ background: SERIE_BENEFICE }} />
          <span className="legend-name">{t("dg.legendeBenefice")}</span>
        </div>
      </div>

      <Tooltip tip={tip} />
    </>
  );
}

/* ---------------------------------------------------------------- Barres */

export function BarList({ data, total, unite }: { data: Repartition[]; total: number; unite?: string }) {
  const { t } = useLangue();
  const [tip, setTip] = useState<Tip>(null);
  const uniteLabel = unite ?? t("viz.uniteClients");
  const max = Math.max(1, ...data.map((d) => d.count));

  return (
    <>
      <div className="bars">
        {data.map((d) => {
          const part = total > 0 ? Math.round((d.count / total) * 100) : 0;
          return (
            <div
              className="bar-row"
              key={d.label}
              onMouseMove={(e) =>
                setTip({
                  x: e.clientX,
                  y: e.clientY,
                  title: d.label,
                  detail: t("viz.detailBarre", { n: d.count, unite: uniteLabel, part }),
                })
              }
              onMouseLeave={() => setTip(null)}
            >
              <span className="bar-label" title={d.label}>
                {d.label}
              </span>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${(d.count / max) * 100}%` }} />
              </div>
              <span className="bar-value">{d.count}</span>
            </div>
          );
        })}
      </div>
      <Tooltip tip={tip} />
    </>
  );
}

/* ----------------------------------------------------------------- Donut */

export function Donut({ data, centerLabel }: { data: Repartition[]; centerLabel?: string }) {
  const { t, nombre } = useLangue();
  const [tip, setTip] = useState<Tip>(null);
  const labelCentre = centerLabel ?? t("viz.uniteClients");

  const total = data.reduce((s, d) => s + d.count, 0);
  const R = 62;
  const STROKE = 22;
  const CIRC = 2 * Math.PI * R;
  const GAP = 2; // gap en couleur de surface entre segments (jamais un contour)

  let cursor = 0;
  const segments = data.map((d, i) => {
    const frac = total > 0 ? d.count / total : 0;
    const raw = frac * CIRC;
    const len = Math.max(1, raw - GAP);
    const seg = {
      ...d,
      color: d.label === t("viz.autres") ? REST : RAMP[Math.min(i, RAMP.length - 1)],
      len,
      offset: cursor,
      part: total > 0 ? Math.round(frac * 100) : 0,
    };
    cursor += raw;
    return seg;
  });

  const description = segments.map((s) => `${s.label} ${s.part}%`).join(", ");

  return (
    <div className="donut-wrap">
      <div className="donut">
        <svg width="190" height="190" viewBox="0 0 160 160" role="img" aria-label={t("viz.repartition", { description })}>
          {segments.map((s) => (
            <circle
              key={s.label}
              className="donut-seg"
              cx="80"
              cy="80"
              r={R}
              fill="none"
              style={{ stroke: s.color }}
              strokeWidth={STROKE}
              strokeDasharray={`${s.len} ${CIRC - s.len}`}
              strokeDashoffset={-s.offset}
              onMouseMove={(e) =>
                setTip({
                  x: e.clientX,
                  y: e.clientY,
                  title: s.label,
                  detail: t("viz.detailSegment", { n: s.count, part: s.part }),
                })
              }
              onMouseLeave={() => setTip(null)}
            />
          ))}
        </svg>
        <div className="donut-center">
          <div className="dc-value">{nombre(total)}</div>
          <div className="dc-label">{labelCentre}</div>
        </div>
      </div>

      {/* La légende porte l'identité et les valeurs : rien ne repose sur la couleur seule. */}
      <div className="legend">
        {segments.map((s) => (
          <div className="legend-item" key={s.label}>
            <span className="legend-dot" style={{ background: s.color }} />
            <span className="legend-name" title={s.label}>
              {s.label}
            </span>
            <span className="legend-val">{s.part}%</span>
          </div>
        ))}
      </div>

      <Tooltip tip={tip} />
    </div>
  );
}

/* ============================================================== Direction */

/* Rampe catégorielle définie dans styles.css (tokens --cat-*). L'ordre est
   fixe et une entité garde sa couleur quel que soit son rang : changer de
   filtre ne doit jamais repeindre ce qui reste à l'écran. */
const CATEGORIES = ["var(--cat-1)", "var(--cat-2)", "var(--cat-3)", "var(--cat-4)"];
const CAT_RESTE = "var(--cat-rest)";

/* L'animation d'entrée est entièrement en CSS (voir « croitre » et
   « apparaitre » dans styles.css), et non pilotée depuis React.
   Une version antérieure basculait un état via requestAnimationFrame : dans un
   onglet en arrière-plan, rAF ne se déclenche pas, les marques restaient à
   longueur nulle et le graphique s'affichait vide. Une animation CSS part
   toujours de la géométrie finale, elle ne peut pas rester bloquée. Le rejeu
   au changement de filtre se fait par la clé de remontage côté page. */

export type LigneProduit = {
  groupe: string;
  produit: string;
  nbVentes: number;
  valeurCourte: string;
  detail: string;
};

/**
 * Pour chaque groupe, le produit qui y domine.
 *
 * La couleur suit le PRODUIT et rien d'autre : on voit d'un coup d'œil qu'un
 * même produit gagne chez plusieurs commerciaux, et changer de filtre ne
 * repeint pas ce qui reste à l'écran. L'ordre de référence vient du serveur
 * (« ordreProduits ») ; s'il manque, on retombe sur l'ordre d'apparition.
 *
 * La couleur ne porte jamais seule l'information : le nom du produit est
 * écrit sur chaque ligne et repris en légende.
 */
export function TopProduits({ lignes, ordreProduits }: { lignes: LigneProduit[]; ordreProduits?: string[] }) {
  const [tip, setTip] = useState<Tip>(null);
  const max = Math.max(1, ...lignes.map((l) => l.nbVentes));

  const reference = ordreProduits ?? [...new Set(lignes.map((l) => l.produit))];
  const couleurDe = (produit: string) => {
    const i = reference.indexOf(produit);
    return i >= 0 && i < CATEGORIES.length ? CATEGORIES[i] : CAT_RESTE;
  };

  // La légende ne montre que les produits réellement présents dans la vue.
  const presents = reference.filter((p) => lignes.some((l) => l.produit === p));
  const nommes = presents.filter((p) => reference.indexOf(p) < CATEGORIES.length);
  const surplus = presents.length - nommes.length;

  return (
    <>
      <div className="bars">
        {lignes.map((l) => (
          <div
            className="bar-row bar-row-double"
            key={l.groupe}
            onMouseMove={(e) =>
              setTip({ x: e.clientX, y: e.clientY, title: `${l.groupe} · ${l.produit}`, detail: l.detail })
            }
            onMouseLeave={() => setTip(null)}
          >
            <span className="bar-label" title={l.groupe}>
              <span className="bar-label-principal">{l.groupe}</span>
              <span className="bar-label-second" title={l.produit}>
                {l.produit}
              </span>
            </span>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{ width: `${(l.nbVentes / max) * 100}%`, background: couleurDe(l.produit) }}
              />
            </div>
            <span className="bar-value">{l.valeurCourte}</span>
          </div>
        ))}
      </div>

      <div className="legend legend-inline">
        {nommes.map((p) => (
          <div className="legend-item" key={p}>
            <span className="legend-dot" style={{ background: couleurDe(p) }} />
            <span className="legend-name" title={p}>
              {p}
            </span>
          </div>
        ))}
        {surplus > 0 && (
          <div className="legend-item">
            <span className="legend-dot" style={{ background: CAT_RESTE }} />
            <span className="legend-name">+{surplus}</span>
          </div>
        )}
      </div>

      <Tooltip tip={tip} />
    </>
  );
}

/**
 * Donut de composition, à survol actif.
 *
 * Légitime ici parce que la question posée est bien une part-de-tout, et
 * seulement tant qu'on reste sous sept segments : au-delà les parts voisines
 * deviennent impossibles à comparer, d'où le repli de la traîne en « Autres ».
 * Pour comparer des valeurs proches, c'est la vue en barres qui répond, d'où
 * la bascule offerte à côté.
 *
 * Le centre affiche le total, et la part survolée quand il y en a une : c'est
 * l'endroit où le regard est déjà posé, autant y mettre la réponse.
 */
export function DonutInteractif({
  lignes,
  libelleCentre,
  totalFormate,
}: {
  /** « valeurCourte » est abrégée pour l'affichage, « detail » exact pour le survol. */
  lignes: { label: string; valeur: number; valeurCourte: string; detail: string }[];
  libelleCentre: string;
  totalFormate: string;
}) {
  const [actif, setActif] = useState<string | null>(null);
  const [tip, setTip] = useState<Tip>(null);

  const total = lignes.reduce((s, l) => s + l.valeur, 0);
  const R = 62;
  const STROKE = 24;
  const CIRC = 2 * Math.PI * R;
  const GAP = 2; // séparation en couleur de surface, jamais un contour

  let curseur = 0;
  const segments = lignes.map((l, i) => {
    const part = total > 0 ? l.valeur / total : 0;
    const brut = part * CIRC;
    const seg = {
      ...l,
      couleur: i >= RAMP.length ? REST : RAMP[i],
      longueur: Math.max(1, brut - GAP),
      decalage: curseur,
      partPct: Math.round(part * 100),
    };
    curseur += brut;
    return seg;
  });

  const survole = segments.find((s) => s.label === actif) ?? null;
  const description = segments.map((s) => `${s.label} ${s.partPct}%`).join(", ");

  return (
    <div className="donut-wrap donut-wrap-large">
      <div className="donut">
        <svg width="190" height="190" viewBox="0 0 160 160" role="img" aria-label={description}>
          <g className="donut-arcs" transform="rotate(-90 80 80)">
            {segments.map((s) => (
              <circle
                key={s.label}
                className={`donut-seg${actif && actif !== s.label ? " estompe" : ""}${
                  actif === s.label ? " actif" : ""
                }`}
                cx="80"
                cy="80"
                r={R}
                fill="none"
                style={{ stroke: s.couleur }}
                strokeWidth={STROKE}
                strokeDasharray={`${s.longueur} ${CIRC - s.longueur}`}
                strokeDashoffset={-s.decalage}
                onMouseEnter={() => setActif(s.label)}
                onMouseLeave={() => {
                  setActif(null);
                  setTip(null);
                }}
                onMouseMove={(e) =>
                  setTip({ x: e.clientX, y: e.clientY, title: s.label, detail: s.detail })
                }
              />
            ))}
          </g>
        </svg>
        <div className="donut-center">
          <div className="dc-value">{survole ? survole.valeurCourte : totalFormate}</div>
          <div className="dc-label">{survole ? `${survole.label} · ${survole.partPct}%` : libelleCentre}</div>
        </div>
      </div>

      {/* La légende porte l'identité et les valeurs : rien ne repose sur la
          couleur seule. Elle est aussi une cible de survol, pour atteindre les
          parts trop fines à viser sur le cercle. */}
      <div className="legend">
        {segments.map((s) => (
          <div
            className={`legend-item legend-item-actionnable${actif === s.label ? " actif" : ""}${
              actif && actif !== s.label ? " estompe" : ""
            }`}
            key={s.label}
            onMouseEnter={() => setActif(s.label)}
            onMouseLeave={() => {
              setActif(null);
              setTip(null);
            }}
            onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, title: s.label, detail: s.detail })}
          >
            <span className="legend-dot" style={{ background: s.couleur }} />
            <span className="legend-name" title={s.label}>
              {s.label}
            </span>
            <span className="legend-val">{s.partPct}%</span>
          </div>
        ))}
      </div>

      <Tooltip tip={tip} />
    </div>
  );
}

/**
 * Jauge circulaire compacte, posée dans une tuile d'indicateur.
 *
 * Elle ne remplace pas le chiffre, elle le double : un pourcentage se lit plus
 * vite en fraction de cercle qu'en caractères, mais reste écrit au centre.
 * Le rail gris donne l'échelle, sans quoi 30% et 80% se ressembleraient.
 */
export function Jauge({
  valeurPct,
  couleur = "var(--brand)",
  taille = 54,
  epaisseur = 6,
}: {
  valeurPct: number;
  couleur?: string;
  taille?: number;
  epaisseur?: number;
}) {
  const borne = Math.max(0, Math.min(100, valeurPct));
  const r = (taille - epaisseur) / 2;
  const circ = 2 * Math.PI * r;
  const rempli = (borne / 100) * circ;

  return (
    <div className="jauge" style={{ width: taille, height: taille }}>
      <svg width={taille} height={taille} aria-hidden>
        <g transform={`rotate(-90 ${taille / 2} ${taille / 2})`}>
          <circle
            cx={taille / 2}
            cy={taille / 2}
            r={r}
            fill="none"
            stroke="var(--viz-track)"
            strokeWidth={epaisseur}
          />
          <circle
            className="jauge-arc"
            cx={taille / 2}
            cy={taille / 2}
            r={r}
            fill="none"
            stroke={couleur}
            strokeWidth={epaisseur}
            strokeLinecap="round"
            strokeDasharray={`${rempli} ${circ - rempli}`}
          />
        </g>
      </svg>
      <span className="jauge-valeur">{borne}%</span>
    </div>
  );
}

export type PointMois = { mois: string; libelle: string; ca: number; benefice: number; nbVentes: number };

/**
 * Évolution mensuelle du chiffre d'affaires.
 *
 * Colonnes et non courbe : les mois sont des périodes closes, pas un continuum,
 * et une colonne se survole plus facilement qu'un point. Chaque colonne est
 * posée sur un rail clair qui matérialise le maximum : sans lui, un mois faible
 * ressemble à un mois manquant.
 *
 * Le bénéfice se superpose en teinte foncée à l'intérieur de la colonne : les
 * deux grandeurs partagent la même échelle en XAF, il n'y a donc qu'un seul
 * axe, et le bénéfice est toujours une part du chiffre d'affaires.
 */
export function EvolutionMensuelle({ points }: { points: PointMois[] }) {
  const { t, nombre } = useLangue();
  const [tip, setTip] = useState<Tip>(null);
  const max = Math.max(1, ...points.map((p) => p.ca));

  return (
    <>
      <div className="evo">
        {points.map((p) => {
          const hCa = (p.ca / max) * 100;
          const hBenefice = p.ca > 0 ? (p.benefice / p.ca) * 100 : 0;
          return (
            <div
              className="evo-col"
              key={p.mois}
              onMouseMove={(e) =>
                setTip({
                  x: e.clientX,
                  y: e.clientY,
                  title: p.libelle,
                  detail:
                    p.nbVentes === 0
                      ? t("dg.moisSansVente")
                      : t("dg.moisDetail", {
                          ca: nombre(p.ca),
                          benefice: nombre(p.benefice),
                          n: nombre(p.nbVentes),
                        }),
                })
              }
              onMouseLeave={() => setTip(null)}
            >
              <div className="evo-rail">
                <div className="evo-ca" style={{ height: `${hCa}%` }}>
                  <div className="evo-benefice" style={{ height: `${hBenefice}%` }} />
                </div>
              </div>
              <span className="evo-mois">{p.libelle}</span>
            </div>
          );
        })}
      </div>

      <div className="legend legend-inline">
        <div className="legend-item">
          <span className="legend-dot" style={{ background: "var(--viz-4)" }} />
          <span className="legend-name">{t("dg.legendeCa")}</span>
        </div>
        <div className="legend-item">
          <span className="legend-dot" style={{ background: "var(--viz-1)" }} />
          <span className="legend-name">{t("dg.legendeBenefice")}</span>
        </div>
      </div>

      <Tooltip tip={tip} />
    </>
  );
}

export type SemaineCharge = { cle: string; libelle: string; recues: number; rendues: number };

/**
 * Reçues contre rendues, semaine par semaine.
 *
 * Deux séries groupées plutôt que superposées : ce ne sont pas deux parts d'un
 * même total, ce sont deux flux, et l'une peut dépasser l'autre dans les deux
 * sens. Même unité, donc un seul axe et une seule échelle ; les mettre sur deux
 * échelles ferait croire à un équilibre là où la file grossit.
 *
 * C'est l'écart durable entre les deux qui informe, pas la hauteur d'une barre :
 * un délai moyen reste bon jusqu'au jour où la file a trop grossi pour tenir.
 */
export function ChargeHebdomadaire({ semaines }: { semaines: SemaineCharge[] }) {
  const { t, nombre } = useLangue();
  const [tip, setTip] = useState<Tip>(null);
  const max = Math.max(1, ...semaines.map((s) => Math.max(s.recues, s.rendues)));

  return (
    <>
      <div className="chg">
        {semaines.map((s) => (
          <div
            className="chg-sem"
            key={s.cle}
            onMouseMove={(e) =>
              setTip({
                x: e.clientX,
                y: e.clientY,
                title: s.libelle,
                detail: t("cp.semaineDetail", {
                  recues: nombre(s.recues),
                  rendues: nombre(s.rendues),
                }),
              })
            }
            onMouseLeave={() => setTip(null)}
          >
            <div className="chg-paire">
              <div className="chg-rail">
                <div
                  className="chg-barre chg-recues"
                  style={{ height: `${(s.recues / max) * 100}%` }}
                />
              </div>
              <div className="chg-rail">
                <div
                  className="chg-barre chg-rendues"
                  style={{ height: `${(s.rendues / max) * 100}%` }}
                />
              </div>
            </div>
            <span className="chg-libelle">{s.libelle}</span>
          </div>
        ))}
      </div>

      <div className="legend legend-inline">
        <div className="legend-item">
          <span className="legend-dot" style={{ background: "var(--viz-4)" }} />
          <span className="legend-name">{t("cp.legendeRecues")}</span>
        </div>
        <div className="legend-item">
          <span className="legend-dot" style={{ background: "var(--viz-1)" }} />
          <span className="legend-name">{t("cp.legendeRendues")}</span>
        </div>
      </div>

      <Tooltip tip={tip} />
    </>
  );
}
