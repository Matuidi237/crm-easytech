/**
 * Extrait les tracés de l'Afrique depuis « @svg-maps/world » (MIT).
 *
 * Le résultat est versionné dans « src/data/afrique.ts » : l'application
 * n'embarque pas la carte du monde entière pour en afficher un continent, et
 * elle ne dépend d'aucun paquet au moment de l'exécution. Relancer ce script
 * n'a de sens que pour reprendre une version plus récente de la source :
 *
 *   npm install --no-save @svg-maps/world
 *   node scripts/extraire-carte-afrique.mjs
 */

import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const monde = require("@svg-maps/world").default;

/* Les cinquante-sept territoires du continent et des îles rattachées, avec
   leur nom français. Le code ISO reste la clé : les noms changent, les codes
   non, et c'est sur eux que les données se raccordent. */
const AFRIQUE = {
  dz: "Algérie",
  ao: "Angola",
  bj: "Bénin",
  bw: "Botswana",
  bf: "Burkina Faso",
  bi: "Burundi",
  cm: "Cameroun",
  cv: "Cap-Vert",
  cf: "République centrafricaine",
  td: "Tchad",
  km: "Comores",
  cd: "République démocratique du Congo",
  cg: "Congo",
  ci: "Côte d'Ivoire",
  dj: "Djibouti",
  eg: "Égypte",
  gq: "Guinée équatoriale",
  er: "Érythrée",
  et: "Éthiopie",
  ga: "Gabon",
  gm: "Gambie",
  gh: "Ghana",
  gn: "Guinée",
  gw: "Guinée-Bissau",
  ke: "Kenya",
  ls: "Lesotho",
  lr: "Liberia",
  ly: "Libye",
  mg: "Madagascar",
  mw: "Malawi",
  ml: "Mali",
  mr: "Mauritanie",
  mu: "Maurice",
  ma: "Maroc",
  mz: "Mozambique",
  na: "Namibie",
  ne: "Niger",
  ng: "Nigeria",
  rw: "Rwanda",
  st: "Sao Tomé-et-Principe",
  sn: "Sénégal",
  sc: "Seychelles",
  sl: "Sierra Leone",
  so: "Somalie",
  za: "Afrique du Sud",
  ss: "Soudan du Sud",
  sd: "Soudan",
  sz: "Eswatini",
  tz: "Tanzanie",
  tg: "Togo",
  tn: "Tunisie",
  ug: "Ouganda",
  zm: "Zambie",
  zw: "Zimbabwe",
  eh: "Sahara occidental",
  yt: "Mayotte",
  re: "La Réunion",
};

/**
 * Boîte englobante d'un tracé.
 *
 * La source n'emploie que « m » relatif, des lignes implicites et « z » : un
 * analyseur complet des courbes de Bézier serait du travail perdu. Si une
 * autre commande apparaît un jour, le script s'arrête plutôt que de rendre
 * une boîte fausse en silence.
 */
function boite(d) {
  const jetons = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  let x = 0;
  let y = 0;
  let debutX = 0;
  let debutY = 0;
  let commande = null;
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };

  for (let i = 0; i < jetons.length; i += 1) {
    const j = jetons[i];
    if (/^[a-zA-Z]$/.test(j)) {
      if (!"mMzZ".includes(j)) throw new Error(`Commande non gérée : ${j}`);
      commande = j;
      if (j === "z" || j === "Z") {
        x = debutX;
        y = debutY;
      }
      continue;
    }
    const dx = Number(j);
    const dy = Number(jetons[i + 1]);
    i += 1;
    if (commande === "M") {
      x = dx;
      y = dy;
      debutX = x;
      debutY = y;
      commande = "L";
    } else if (commande === "m") {
      x += dx;
      y += dy;
      debutX = x;
      debutY = y;
      /* Les paires qui suivent un « m » sont des lignes, pas des
         déplacements : c'est la règle SVG, et l'ignorer décalait tout. */
      commande = "l";
    } else if (commande === "l") {
      x += dx;
      y += dy;
    } else {
      x = dx;
      y = dy;
    }
    if (x < b.x0) b.x0 = x;
    if (y < b.y0) b.y0 = y;
    if (x > b.x1) b.x1 = x;
    if (y > b.y1) b.y1 = y;
  }
  return b;
}

/**
 * Réécrit un tracé en coordonnées absolues, arrondies au centième.
 *
 * La source accumule des déplacements relatifs à six décimales. Arrondir ces
 * déplacements tels quels ferait dériver le tracé, chaque erreur s'ajoutant à
 * la précédente sur un millier de points. On cumule donc en pleine précision
 * et on n'arrondit qu'à l'écriture, ce qui borne l'écart au centième partout.
 *
 * Au centième, dans un repère large de 242 unités rendu sur cinq cents
 * pixels, l'écart vaut deux centièmes de pixel. Le fichier perd la moitié de
 * son poids pour une différence que personne ne peut voir.
 */
function absolu(d) {
  const jetons = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const sortie = [];
  /* Deux positions courantes : l'exacte, qui suit la source, et celle du
     tracé écrit, en centièmes entiers. Le déplacement émis est la différence
     des deux, si bien que l'erreur d'un point est reprise par le suivant au
     lieu de s'accumuler. Le tracé reste relatif, donc court, et ne derive
     jamais de plus d'un centième. */
  let x = 0;
  let y = 0;
  let ex = 0;
  let ey = 0;
  let debut = null;
  let commande = null;
  const cent = (n) => Math.round(n * 100);
  const txt = (c) => String(c / 100);

  for (let i = 0; i < jetons.length; i += 1) {
    const j = jetons[i];
    if (/^[a-zA-Z]$/.test(j)) {
      if (!"mMzZ".includes(j)) throw new Error(`Commande non gérée : ${j}`);
      commande = j;
      if (j === "z" || j === "Z") {
        sortie.push("z");
        if (debut) {
          x = debut.x;
          y = debut.y;
          ex = debut.ex;
          ey = debut.ey;
        }
      }
      continue;
    }
    const a = Number(j);
    const b = Number(jetons[i + 1]);
    i += 1;

    const neuf = commande === "M" || commande === "m";
    x = commande === "M" || commande === "L" ? a : x + a;
    y = commande === "M" || commande === "L" ? b : y + b;

    const dx = cent(x) - ex;
    const dy = cent(y) - ey;
    ex += dx;
    ey += dy;

    if (neuf) {
      sortie.push(`m${txt(dx)} ${txt(dy)}`);
      debut = { x, y, ex, ey };
      /* Les paires qui suivent un « m » sont des lignes, pas des
         déplacements : c'est la règle SVG, et l'ignorer décalait tout. */
      commande = commande === "M" ? "L" : "l";
    } else {
      sortie.push(`${txt(dx)} ${txt(dy)}`);
    }
  }
  return sortie.join(" ").replace(/ z/g, "z").replace(/z m/g, "zm");
}

/* Les boîtes se mesurent sur le tracé d'origine : « boite » ne connaît que
   les commandes relatives de la source, et la conversion en absolu vient
   après. */
const boites = {};

const pays = Object.entries(AFRIQUE).map(([id, nom]) => {
  const source = monde.locations.find((l) => l.id === id);
  if (!source) throw new Error(`Tracé introuvable pour ${id}`);
  boites[id] = boite(source.path);
  return { id, nom, d: absolu(source.path) };
});

const tout = pays.reduce(
  (acc, p) => {
    const b = boites[p.id];
    return {
      x0: Math.min(acc.x0, b.x0),
      y0: Math.min(acc.y0, b.y0),
      x1: Math.max(acc.x1, b.x1),
      y1: Math.max(acc.y1, b.y1),
    };
  },
  { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
);

const MARGE = 4;
const viewBox = [
  Math.floor(tout.x0 - MARGE),
  Math.floor(tout.y0 - MARGE),
  Math.ceil(tout.x1 - tout.x0 + MARGE * 2),
  Math.ceil(tout.y1 - tout.y0 + MARGE * 2),
].join(" ");

/* Le centre de la boîte et non le centroïde : une pastille posée au barycentre
   d'un pays en croissant tombe hors de ses frontières, et celui de la boîte
   s'en approche assez pour un repère. */
const centres = Object.fromEntries(
  pays.map((p) => {
    const b = boites[p.id];
    return [
      p.id,
      [Math.round(((b.x0 + b.x1) / 2) * 10) / 10, Math.round(((b.y0 + b.y1) / 2) * 10) / 10],
    ];
  })
);

const sortie = `/* Fichier produit par scripts/extraire-carte-afrique.mjs. Ne pas modifier
   à la main : relancer le script.

   Tracés issus de « @svg-maps/world » (licence MIT), réduits au continent
   africain et recadrés. */

export type PaysCarte = {
  /** Code ISO 3166-1 alpha-2, en minuscules. */
  id: string;
  nom: string;
  /** Tracé SVG, dans le repère de VIEW_BOX. */
  d: string;
};

export const VIEW_BOX = ${JSON.stringify(viewBox)};

/** Centre approché de chaque pays, pour y poser un repère. */
export const CENTRES: Record<string, [number, number]> = ${JSON.stringify(centres, null, 2)};

export const PAYS_AFRIQUE: PaysCarte[] = ${JSON.stringify(pays, null, 2)};
`;

writeFileSync(new URL("../src/data/afrique.ts", import.meta.url), sortie, "utf8");
console.log(`${pays.length} pays, viewBox ${viewBox}`);
