/**
 * Reconnaître une valeur à ce qu'elle est, et non à la colonne qui la porte.
 *
 * Les fichiers des commerciaux n'ont pas d'entêtes fiables : « Mail », « E-mail
 * du contact », « Adresse » qui contient parfois un courriel et parfois une rue.
 * Tout ce module répond donc à une seule question, posée sur la valeur
 * elle-même : est-ce que ceci ressemble à un courriel, à un numéro, à un site,
 * à une raison sociale ? C'est ce qui permet de se passer du mapping manuel.
 */

/** Formes juridiques rencontrées en Afrique centrale et de l'Ouest, et au-delà. */
const FORMES_JURIDIQUES = [
  "sarl", "sarlu", "sa", "sas", "sasu", "suarl", "eurl", "snc", "sci", "scp",
  "gie", "ets", "etablissements", "etablissement", "cie", "compagnie",
  "ltd", "limited", "plc", "llc", "inc", "corp", "corporation", "gmbh", "bv",
  "nv", "ag", "srl", "spa", "pty", "cc", "coop", "cooperative", "holding",
  "group", "groupe", "international", "sarls",
];

/** Domaines publics : ils n'identifient jamais une entreprise. */
const DOMAINES_PUBLICS = new Set([
  "gmail.com", "yahoo.com", "yahoo.fr", "hotmail.com", "hotmail.fr", "outlook.com",
  "outlook.fr", "live.com", "live.fr", "msn.com", "aol.com", "icloud.com", "me.com",
  "protonmail.com", "proton.me", "gmx.com", "gmx.fr", "orange.fr", "wanadoo.fr",
  "free.fr", "laposte.net", "sfr.fr", "yandex.com", "mail.com", "mail.ru",
  "zoho.com", "rocketmail.com", "ymail.com",
]);

/**
 * Boîtes de service, non nominatives.
 *
 * Elles ne désignent personne : écrire à « info@ » n'ouvre aucune relation, et
 * c'est précisément ce qu'un commercial doit savoir avant d'appeler. La liste
 * vaut pour les deux langues de l'outil et pour les tournures locales.
 */
const PREFIXES_GENERIQUES = new Set([
  "contact", "contacts", "info", "infos", "information", "informations",
  "hello", "bonjour", "accueil", "welcome", "admin", "administration",
  "service", "services", "serviceclient", "customerservice", "support",
  "secretariat", "secretary", "direction", "office", "bureau", "general",
  "mail", "email", "courrier", "sales", "commercial", "commerciale", "ventes",
  "marketing", "rh", "hr", "recrutement", "jobs", "career", "careers",
  "compta", "comptabilite", "accounting", "facturation", "billing", "finance",
  "noreply", "no-reply", "nepasrepondre", "donotreply", "postmaster", "webmaster",
  "enquiries", "inquiries", "devis", "quote", "achat", "achats", "purchasing",
]);

const RE_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const RE_URL = /\b(?:https?:\/\/)?(?:www\.)?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?:\/[^\s,;]*)?/g;

/**
 * Numéros de téléphone.
 *
 * Volontairement large : indicatif international optionnel, séparateurs libres,
 * huit chiffres au moins. Les numéros africains vont de huit à douze chiffres
 * et s'écrivent avec autant d'espaces que l'auteur en a mis. Le filtrage fin se
 * fait ensuite en comptant les chiffres, pas par une expression rationnelle
 * exhaustive qui rejetterait un format local légitime.
 */
const RE_TELEPHONE = /(?:\+|00)?\d[\d\s().\-]{6,}\d/g;

/* La barre oblique n'est PAS un séparateur interne de numéro mais le séparateur
   de liste le plus courant : « 699 44 55 66 / 677 00 11 22 ». Laissée dans la
   classe ci-dessus, elle soudait les deux numéros en un seul de vingt chiffres,
   aussitôt rejeté comme invraisemblable, et le commercial perdait les deux. */
const SEPARATEURS_DE_LISTE = /[;,/]|\bet\b|\bou\b|\bou bien\b/i;

export function estEmail(v: string): boolean {
  const t = v.trim();
  return new RegExp(`^${RE_EMAIL.source}$`).test(t);
}

export function emailsDe(v: string): string[] {
  return (v.match(RE_EMAIL) ?? []).map((e) => e.toLowerCase());
}

/** Le domaine d'un courriel, ou null si ce n'en est pas un. */
export function domaineDe(email: string): string | null {
  const m = email.trim().toLowerCase().match(/^[^@\s]+@([^@\s]+)$/);
  return m ? m[1] : null;
}

export function estDomainePublic(domaine: string): boolean {
  return DOMAINES_PUBLICS.has(domaine.toLowerCase());
}

/**
 * Adresse de service plutôt que de personne.
 *
 * Le point et le tiret sont retirés avant comparaison : « no-reply » et
 * « service.client » appartiennent à la même famille que leurs variantes
 * collées, et les lister toutes serait sans fin.
 */
export function estEmailGenerique(email: string): boolean {
  const local = email.trim().toLowerCase().split("@")[0];
  if (!local) return false;
  const nu = local.replace(/[._-]/g, "");
  if (PREFIXES_GENERIQUES.has(nu)) return true;
  // « contact2 », « info1 » : même nature, suffixe numérique de boîte multiple.
  return PREFIXES_GENERIQUES.has(nu.replace(/\d+$/, ""));
}

export function telephonesDe(v: string): string[] {
  const trouves = v
    .split(SEPARATEURS_DE_LISTE)
    .flatMap((morceau) => morceau.match(RE_TELEPHONE) ?? []);
  return trouves
    .map((t) => t.trim())
    .filter((t) => {
      const chiffres = t.replace(/\D/g, "");
      // Huit chiffres au moins, quinze au plus : en deçà c'est un montant ou
      // une année, au-delà c'est une concaténation de deux numéros.
      return chiffres.length >= 8 && chiffres.length <= 15;
    });
}

/** Mêmes chiffres, séparateurs ignorés : deux écritures d'un même numéro. */
export function memeTelephone(a: string, b: string): boolean {
  const n = (s: string) => s.replace(/\D/g, "").replace(/^00/, "");
  const x = n(a);
  const y = n(b);
  if (!x || !y) return false;
  // Le plus court doit terminer le plus long : « 677123456 » et
  // « +237677123456 » sont le même poste, l'indicatif en moins.
  return x === y || x.endsWith(y) || y.endsWith(x);
}

export function urlsDe(v: string): string[] {
  const brut = v.match(RE_URL) ?? [];
  return brut
    .filter((u) => !u.includes("@")) // une adresse mail contient un point aussi
    .map((u) => u.trim().replace(/[.,;]$/, ""))
    .filter((u) => /\.[A-Za-z]{2,}$/.test(u.split("/")[0]));
}

/**
 * Nom d'entreprise ramené à sa forme comparable.
 *
 * Accents retirés, forme juridique retirée, ponctuation et espaces écrasés :
 * « Cimenteries du Cameroun (CIMENCAM) S.A. » et « cimenteries du cameroun
 * cimencam » se rejoignent. Sans cela, le dédoublonnage ne verrait presque
 * jamais deux fois la même entreprise, chaque fichier ayant sa typographie.
 */
export function normaliserNom(nom: string): string {
  let s = nom
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  let avant = "";
  // En boucle : « ETS DUPONT SARL » porte une forme à chaque bout.
  while (s !== avant) {
    avant = s;
    for (const f of FORMES_JURIDIQUES) {
      s = s.replace(new RegExp(`(^${f}\\s+|\\s+${f}$)`, "g"), " ").trim();
    }
    s = s.replace(/\s+/g, " ").trim();
  }
  return s || nom.toLowerCase().trim();
}

/**
 * Est-ce que cette valeur ressemble à une raison sociale ?
 *
 * Sert à repérer la colonne des noms quand l'entête ne le dit pas, et à isoler
 * l'entreprise dans un document en prose.
 */
export function ressembleAUnNomEntreprise(v: string): boolean {
  const t = v.trim();
  if (t.length < 2 || t.length > 120) return false;
  if (estEmail(t)) return false;
  if (/^\+?[\d\s().\-/]+$/.test(t)) return false; // que des chiffres
  if (/^(https?:\/\/|www\.)/i.test(t)) return false;

  /* « Tel : 222 20 30 40 » porte des lettres et tient en peu de mots, mais
     c'est une coordonnée, pas une raison sociale. Sans ce filtre, une ligne de
     contact d'un document en prose devenait un client à elle seule. */
  if (/^(tel|tél|téléphone|telephone|phone|mobile|portable|gsm|fax|cel|cell|email|mail|courriel|e-?mail|site|web|adresse|address|contact)\b\s*[:.\-]?/i.test(t)) {
    return false;
  }
  const chiffres = (t.match(/\d/g) ?? []).length;
  if (chiffres > t.replace(/\s/g, "").length / 2) return false;

  const mots = t.split(/\s+/);
  const normalise = t.toLowerCase().replace(/[^a-z\s]/g, " ");
  const porteUneForme = FORMES_JURIDIQUES.some((f) =>
    new RegExp(`(^|\\s)${f}($|\\s)`).test(normalise)
  );
  if (porteUneForme) return true;

  // Sinon : du texte court, pas une phrase.
  return mots.length <= 8 && /[A-Za-zÀ-ÿ]/.test(t);
}

/** Pays reconnus, pour rattacher une fiche sans colonne « pays ». */
const PAYS_CONNUS: Record<string, string> = {
  cameroun: "Cameroun", cameroon: "Cameroun",
  gabon: "Gabon",
  tchad: "Tchad", chad: "Tchad",
  congo: "Congo", "republique du congo": "Congo",
  "rdc": "RDC", "republique democratique du congo": "RDC", drc: "RDC",
  "cote d ivoire": "Côte d'Ivoire", "cote divoire": "Côte d'Ivoire", "ivory coast": "Côte d'Ivoire",
  senegal: "Sénégal",
  benin: "Bénin",
  togo: "Togo",
  mali: "Mali",
  "burkina faso": "Burkina Faso", burkina: "Burkina Faso",
  niger: "Niger",
  guinee: "Guinée", guinea: "Guinée",
  "centrafrique": "Centrafrique", "republique centrafricaine": "Centrafrique",
  "guinee equatoriale": "Guinée équatoriale",
  nigeria: "Nigeria",
  kenya: "Kenya",
  ghana: "Ghana",
  france: "France",
};

export function paysReconnu(v: string): string | null {
  const t = v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return PAYS_CONNUS[t] ?? null;
}
