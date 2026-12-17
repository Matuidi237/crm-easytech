import type { ClientFieldKey } from "../clientFields.js";
import {
  estEmail,
  normaliserNom,
  paysReconnu,
  ressembleAUnNomEntreprise,
  telephonesDe,
  urlsDe,
} from "./motifs.js";
import type { FicheCandidate } from "./types.js";

/**
 * Deviner à quoi servent les colonnes d'un fichier, sans demander à personne.
 *
 * Deux lectures, dans cet ordre. L'entête d'abord, quand elle dit quelque
 * chose : c'est l'intention de celui qui a fait le fichier, et elle prime. Le
 * contenu ensuite, qui tranche le reste : une colonne dont quatre valeurs sur
 * cinq portent une arobase est une colonne de courriels, que son entête
 * s'appelle « Mail », « Adresse » ou rien du tout.
 *
 * L'ancien écran demandait au commercial d'associer chaque colonne à la main.
 * Il le faisait mal, ou pas du tout, et c'est le premier point que la direction
 * a voulu supprimer.
 */

/** Ce qu'une entête peut dire, dans les deux langues et dans les abréviations. */
const SYNONYMES: Record<ClientFieldKey, string[]> = {
  nom: [
    "nom", "nomduclient", "nomclient", "client", "clients", "raisonsociale",
    "societe", "entreprise", "denomination", "name", "clientname", "company",
    "companyname", "businessname", "organisation", "organization", "compte",
    "account", "accountname",
  ],
  adressePhysique: [
    "adresse", "adressephysique", "adressepostale", "localisation", "rue",
    "address", "streetaddress", "street", "location", "siege", "siegesocial",
  ],
  ville: ["ville", "city", "commune", "localite", "town", "cite"],
  pays: ["pays", "country", "nation", "etat", "territoire"],
  siteWeb: [
    "siteweb", "site", "web", "website", "url", "internet", "pageweb",
    "sitinternet", "siteinternet", "domaine", "domain",
  ],
  emailContact: [
    "email", "mail", "adressemail", "adresseemail", "courriel", "emailcontact",
    "mailcontact", "contactemail", "emailaddress", "mel", "adresseelectronique",
    "emailpro", "mailpro",
  ],
  telephone: [
    "telephone", "tel", "tels", "phone", "phonenumber", "mobile", "portable",
    "gsm", "numero", "numerotelephone", "contacttel", "whatsapp", "cell",
    "cellulaire", "fixe", "tellephone",
  ],
  nomContactInterne: [
    "contact", "nomcontact", "contactinterne", "interlocuteur", "responsable",
    "contactname", "personnecontact", "contactperson", "referent", "dirigeant",
    "gerant", "directeur", "manager", "poste", "fonction",
  ],
  commercialEnCharge: [
    "commercial", "commercialencharge", "vendeur", "charge", "chargedecompte",
    "accountmanager", "salesrep", "salesperson", "representant", "apporteur",
  ],
  secteurActivite: [
    "secteur", "secteuractivite", "activite", "domaine", "industrie",
    "industry", "sector", "businesssector", "metier", "branche", "categorie",
    "typeentreprise",
  ],
  chiffreAffaires: [
    "chiffreaffaires", "ca", "chiffredaffaires", "revenue", "turnover",
    "montant", "volume", "budget", "potentiel", "valeur",
  ],
  notes: [
    "notes", "note", "commentaire", "commentaires", "remarque", "remarques",
    "observation", "observations", "comment", "comments", "description",
    "details", "infos", "informations", "divers",
  ],
};

const normaliser = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** Articles et prépositions : ils n'apprennent rien et brouillent la comparaison. */
const MOTS_VIDES = new Set([
  "du", "de", "des", "la", "le", "les", "un", "une", "d", "l", "au", "aux",
  "the", "of", "a", "an", "for", "principal", "principale", "1", "2",
]);

const motsDe = (header: string) =>
  header
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((m) => m && !MOTS_VIDES.has(m));

/**
 * Trois lectures, de la plus sûre à la plus permissive.
 *
 * L'entête entière d'abord, mots vides retirés : « Nom du contact » devient
 * « nomcontact » et désigne bien l'interlocuteur, pas la société. Les mots
 * ensuite, de gauche à droite, parce qu'une entête annonce son sujet avant de
 * le qualifier : « Tel du gérant » est un téléphone, et c'est « tel » qui le
 * dit, pas « gérant ». L'inclusion en dernier, et seulement sur des mots
 * longs, sans quoi « tel » s'attraperait dans « clientele ».
 */
function parEntete(header: string): ClientFieldKey | null {
  const brut = normaliser(header);
  if (!brut) return null;
  const mots = motsDe(header);
  const colle = mots.join("");

  for (const candidat of [brut, colle]) {
    for (const [champ, synonymes] of Object.entries(SYNONYMES) as [ClientFieldKey, string[]][]) {
      if (synonymes.includes(candidat)) return champ;
    }
  }

  for (const mot of mots) {
    for (const [champ, synonymes] of Object.entries(SYNONYMES) as [ClientFieldKey, string[]][]) {
      if (synonymes.includes(mot)) return champ;
    }
  }

  const candidats: { champ: ClientFieldKey; mot: string }[] = [];
  for (const [champ, synonymes] of Object.entries(SYNONYMES) as [ClientFieldKey, string[]][]) {
    for (const mot of synonymes) if (mot.length >= 5 && brut.includes(mot)) candidats.push({ champ, mot });
  }
  candidats.sort((a, b) => b.mot.length - a.mot.length);
  return candidats[0]?.champ ?? null;
}

/** « 12 500 000 », « 1.250.000 » : des groupes de trois, donc un montant. */
const ressembleAUnMontant = (v: string) => /^\d{1,3}([ ., ]\d{3})+([.,]\d{1,2})?$/.test(v.trim());

/**
 * La nature dominante des valeurs d'une colonne.
 *
 * Le téléphone est le plus délicat : un chiffre d'affaires en francs CFA a le
 * même nombre de chiffres qu'un numéro. Une colonne de montants est donc
 * écartée avant tout, sinon « CA estimé » finit en téléphone.
 */
function parContenu(valeurs: string[]): ClientFieldKey | null {
  const pleines = valeurs.filter((v) => v.trim() !== "");
  if (pleines.length < 2) return null;
  const part = (f: (v: string) => boolean) => pleines.filter(f).length / pleines.length;

  if (part((v) => estEmail(v)) >= 0.6) return "emailContact";
  if (part((v) => urlsDe(v).length > 0 && !estEmail(v) && !/\s/.test(v.trim())) >= 0.6) return "siteWeb";
  if (part(ressembleAUnMontant) >= 0.5) return "chiffreAffaires";
  if (part((v) => telephonesDe(v).length > 0 && !/[A-Za-z]{3}/.test(v)) >= 0.6) return "telephone";
  if (part((v) => paysReconnu(v) !== null) >= 0.6) return "pays";
  return null;
}

/**
 * Le contenu contredit-il l'entête de façon certaine ?
 *
 * Seulement pour le courriel et le site : une arobase ne trompe pas, et une
 * colonne « Coordonnées » pleine d'adresses est une colonne d'adresses quoi
 * qu'annonce son titre. Le téléphone en est exclu à dessein, il se confond
 * avec les montants.
 */
function contenuContredit(valeurs: string[]): ClientFieldKey | null {
  const pleines = valeurs.filter((v) => v.trim() !== "");
  if (pleines.length < 2) return null;
  const part = (f: (v: string) => boolean) => pleines.filter(f).length / pleines.length;
  if (part((v) => estEmail(v.split(/[;,\s]+/)[0] ?? "")) >= 0.8) return "emailContact";
  if (part((v) => !estEmail(v) && !/\s/.test(v.trim()) && urlsDe(v).length > 0) >= 0.8) return "siteWeb";
  return null;
}

export type Reconnaissance = {
  mapping: Record<string, ClientFieldKey | null>;
  /** Comment chaque colonne a été reconnue, pour pouvoir l'expliquer à l'écran. */
  motifs: Record<string, "entete" | "contenu" | "deduit" | null>;
};

export function reconnaitreColonnes(
  headers: string[],
  rows: Record<string, unknown>[]
): Reconnaissance {
  const mapping: Record<string, ClientFieldKey | null> = {};
  const motifs: Reconnaissance["motifs"] = {};
  const pris = new Set<ClientFieldKey>();

  const valeursDe = (h: string) => rows.map((r) => (r[h] === undefined || r[h] === null ? "" : String(r[h])));

  for (const h of headers) {
    const annonce = parEntete(h);
    // Le contenu l'emporte quand il est sans équivoque : une colonne dite
    // « Coordonnées » mais remplie d'adresses mail est une colonne d'adresses.
    const dementi = contenuContredit(valeursDe(h));
    const champ = dementi && dementi !== annonce && !pris.has(dementi) ? dementi : annonce;
    const parQuoi = champ === dementi && champ !== annonce ? "contenu" : "entete";

    // « notes » peut légitimement venir de plusieurs colonnes ; les autres
    // champs n'acceptent qu'une source, la première.
    if (champ && (!pris.has(champ) || champ === "notes")) {
      mapping[h] = champ;
      motifs[h] = parQuoi;
      pris.add(champ);
    } else {
      mapping[h] = null;
      motifs[h] = null;
    }
  }

  for (const h of headers) {
    if (mapping[h]) continue;
    const champ = parContenu(valeursDe(h));
    if (champ && !pris.has(champ)) {
      mapping[h] = champ;
      motifs[h] = "contenu";
      pris.add(champ);
    }
  }

  /* Le nom en dernier recours : sans lui rien ne s'importe, et beaucoup de
     fichiers nomment cette colonne « A », « Société 2024 » ou rien. On prend la
     première colonne encore libre dont les valeurs ressemblent à des raisons
     sociales et qui ne se répète pas, un secteur ou une ville se répétant
     beaucoup sur un même fichier. */
  if (!pris.has("nom")) {
    let meilleur: { header: string; score: number } | null = null;
    for (const h of headers) {
      if (mapping[h]) continue;
      const vals = valeursDe(h).filter((v) => v.trim() !== "");
      if (vals.length < 1) continue;
      const partNoms = vals.filter(ressembleAUnNomEntreprise).length / vals.length;
      if (partNoms < 0.7) continue;
      const diversite = new Set(vals.map((v) => normaliserNom(v))).size / vals.length;
      const score = partNoms * diversite;
      if (!meilleur || score > meilleur.score) meilleur = { header: h, score };
    }
    if (meilleur) {
      mapping[meilleur.header] = "nom";
      motifs[meilleur.header] = "deduit";
      pris.add("nom");
    }
  }

  return { mapping, motifs };
}

/** Le chiffre d'affaires écrit à la main : « 12 500 000 FCFA », « 1.2M », « 3,5 ». */
export function montantDe(v: unknown): number | null {
  if (typeof v === "number") return isNaN(v) ? null : v;
  const brut = String(v).trim();
  if (!brut) return null;

  const multiplicateur = /\d\s*m(illion)?s?\b/i.test(brut) ? 1_000_000 : /\d\s*k\b/i.test(brut) ? 1_000 : 1;
  let s = brut.replace(/[^\d.,-]/g, "");
  if (!s) return null;

  /* Séparateurs : « 12,500,000 » est anglais, « 12 500,75 » est français. On
     regarde le dernier séparateur et ce qui le suit. Deux chiffres après,
     c'est une décimale ; trois, c'est un groupe de milliers. */
  const dernierPoint = s.lastIndexOf(".");
  const derniereVirgule = s.lastIndexOf(",");
  const dernier = Math.max(dernierPoint, derniereVirgule);
  if (dernier >= 0) {
    const decimales = s.length - dernier - 1;
    if (decimales === 3) s = s.replace(/[.,]/g, "");
    else s = s.slice(0, dernier).replace(/[.,]/g, "") + "." + s.slice(dernier + 1);
  }

  const n = parseFloat(s);
  return isNaN(n) ? null : n * multiplicateur;
}

export function fichesDepuisTableau(
  headers: string[],
  rows: Record<string, unknown>[],
  mapping: Record<string, ClientFieldKey | null>
): { fiches: FicheCandidate[]; lignesSansNom: number[] } {
  const fiches: FicheCandidate[] = [];
  const lignesSansNom: number[] = [];

  rows.forEach((row, i) => {
    const fiche: FicheCandidate = { ligne: i + 2, champs: {}, emailsSupplementaires: [], telephonesSupplementaires: [] };

    for (const h of headers) {
      const champ = mapping[h];
      if (!champ) continue;
      const brut = row[h];
      if (brut === undefined || brut === null || String(brut).trim() === "") continue;
      const v = String(brut).trim();

      if (champ === "chiffreAffaires") {
        const n = montantDe(v);
        if (n !== null) fiche.champs.chiffreAffaires = n;
        continue;
      }

      /* Une cellule peut en porter deux : « 677 11 22 33 / 699 44 55 66 ».
         Le premier renseigne la fiche, les suivants sont gardés à part plutôt
         que perdus ou concaténés dans un champ qui attend une seule valeur. */
      if (champ === "telephone") {
        const nums = telephonesDe(v);
        if (nums.length === 0) continue;
        fiche.champs.telephone = nums[0];
        fiche.telephonesSupplementaires.push(...nums.slice(1));
        continue;
      }
      if (champ === "emailContact") {
        const mails = v.split(/[;,\s]+/).filter(estEmail).map((m) => m.toLowerCase());
        if (mails.length === 0) continue;
        fiche.champs.emailContact = mails[0];
        fiche.emailsSupplementaires.push(...mails.slice(1));
        continue;
      }
      if (champ === "pays") {
        fiche.champs.pays = paysReconnu(v) ?? v;
        continue;
      }
      if (champ === "notes" && fiche.champs.notes) {
        // Plusieurs colonnes de commentaires : on les joint au lieu d'écraser.
        fiche.champs.notes = `${fiche.champs.notes}\n${v}`;
        continue;
      }

      (fiche.champs as Record<string, unknown>)[champ] = v;
    }

    if (!fiche.champs.nom) {
      // Ligne entièrement vide : du remplissage de tableur, pas une erreur.
      const vide = headers.every((h) => row[h] === undefined || row[h] === null || String(row[h]).trim() === "");
      if (!vide) lignesSansNom.push(i + 2);
      return;
    }

    fiches.push(fiche);
  });

  return { fiches, lignesSansNom };
}
