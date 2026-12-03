/**
 * Du nom d'un pays à son code ISO.
 *
 * Le champ « pays » des fiches clients est du texte libre, saisi à la main ou
 * repris d'un fichier importé. On y trouve « Côte d'Ivoire », « Cote
 * d'ivoire », « RDC » et « Congo-Kinshasa » pour deux pays distincts. Une
 * carte ne peut pas colorier du texte libre : il lui faut une clé stable, et
 * c'est le code ISO 3166-1 alpha-2 qui la fournit.
 *
 * La table vit ici et non côté interface : c'est le serveur qui détient les
 * données, et deux tables de correspondance finiraient par diverger. L'API
 * renvoie donc le code en plus du nom, et l'interface n'a plus à deviner.
 *
 * Seule l'Afrique est couverte, puisque seule l'Afrique est dessinée. Un pays
 * hors table n'est pas une erreur : il garde son nom, il reste compté dans
 * les totaux, et il n'apparaît simplement pas sur la carte.
 */

/** Minuscules, sans accents ni ponctuation : « Côte d'Ivoire » et « cote
    d ivoire » doivent tomber sur la même clé. */
function normaliser(nom: string): string {
  return nom
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/* Nom usuel, variantes françaises et anglaises, abréviations courantes. La
   liste n'a pas à être exhaustive : elle a à couvrir ce que des gens tapent. */
const VARIANTES: Record<string, string[]> = {
  dz: ["algerie", "algeria"],
  ao: ["angola"],
  bj: ["benin"],
  bw: ["botswana"],
  bf: ["burkina faso", "burkina"],
  bi: ["burundi"],
  cm: ["cameroun", "cameroon"],
  cv: ["cap vert", "cabo verde", "cape verde"],
  cf: [
    "republique centrafricaine",
    "centrafrique",
    "central african republic",
    "rca",
  ],
  td: ["tchad", "chad"],
  km: ["comores", "comoros"],
  cd: [
    "republique democratique du congo",
    "rd congo",
    "rdc",
    "congo kinshasa",
    "congo rdc",
    "drc",
    "democratic republic of the congo",
    "zaire",
  ],
  cg: ["congo", "congo brazzaville", "republique du congo", "republic of the congo"],
  ci: ["cote d ivoire", "cote divoire", "ivory coast", "rci"],
  dj: ["djibouti"],
  eg: ["egypte", "egypt"],
  gq: ["guinee equatoriale", "equatorial guinea"],
  er: ["erythree", "eritrea"],
  et: ["ethiopie", "ethiopia"],
  ga: ["gabon"],
  gm: ["gambie", "gambia"],
  gh: ["ghana"],
  gn: ["guinee", "guinea", "guinee conakry"],
  gw: ["guinee bissau", "guinea bissau"],
  ke: ["kenya"],
  ls: ["lesotho"],
  lr: ["liberia"],
  ly: ["libye", "libya"],
  mg: ["madagascar"],
  mw: ["malawi"],
  ml: ["mali"],
  mr: ["mauritanie", "mauritania"],
  mu: ["maurice", "ile maurice", "mauritius"],
  ma: ["maroc", "morocco"],
  mz: ["mozambique"],
  na: ["namibie", "namibia"],
  ne: ["niger"],
  ng: ["nigeria", "nigéria"],
  rw: ["rwanda"],
  st: ["sao tome et principe", "sao tome and principe", "sao tome"],
  sn: ["senegal"],
  sc: ["seychelles"],
  sl: ["sierra leone"],
  so: ["somalie", "somalia"],
  za: ["afrique du sud", "south africa", "rsa"],
  ss: ["soudan du sud", "south sudan"],
  sd: ["soudan", "sudan"],
  sz: ["eswatini", "swaziland"],
  tz: ["tanzanie", "tanzania"],
  tg: ["togo"],
  tn: ["tunisie", "tunisia"],
  ug: ["ouganda", "uganda"],
  zm: ["zambie", "zambia"],
  zw: ["zimbabwe"],
  eh: ["sahara occidental", "western sahara"],
  yt: ["mayotte"],
  re: ["la reunion", "reunion"],
};

const PAR_NOM = new Map<string, string>();
for (const [iso, noms] of Object.entries(VARIANTES)) {
  PAR_NOM.set(iso, iso);
  for (const n of noms) PAR_NOM.set(normaliser(n), iso);
}

/** Le code ISO d'un nom de pays, ou null s'il n'est pas sur la carte. */
export function isoDe(pays: string | null | undefined): string | null {
  if (!pays) return null;
  return PAR_NOM.get(normaliser(pays)) ?? null;
}

/**
 * Tous les noms de la base qui désignent ce pays.
 *
 * Sert à retrouver les enregistrements d'un pays à partir de son code : deux
 * orthographes du même pays doivent rendre la même page, sans quoi la carte
 * mènerait à un écran qui ne compte que la moitié des clients.
 */
export function nomsDe(iso: string, nomsConnus: (string | null)[]): string[] {
  const cible = iso.toLowerCase();
  const vus = new Set<string>();
  for (const n of nomsConnus) {
    if (n && isoDe(n) === cible) vus.add(n);
  }
  return [...vus];
}
