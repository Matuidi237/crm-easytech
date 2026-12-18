import { prisma } from "./prisma.js";
import { manquesALaCreation, type ChampContact } from "./contactRequis.js";
import type { ClientFieldKey } from "./clientFields.js";
import type { FicheCandidate } from "./extraction/types.js";
import {
  domaineDe,
  estDomainePublic,
  estEmailGenerique,
  memeTelephone,
  normaliserNom,
} from "./extraction/motifs.js";

/**
 * Confronter ce qu'un fichier apporte à ce que la base détient déjà.
 *
 * Règle voulue par la direction, et qui tient en une phrase : on n'écrit une
 * fiche que si elle apporte quelque chose. Si CIMENCAM est déjà suivi par
 * Carla et que Rachel arrive avec un contact que personne n'avait, ce contact
 * entre dans la fiche existante. Si Rachel n'apporte que ce qui s'y trouve
 * déjà, la ligne est ignorée : un import qui ne dit rien de neuf ne doit rien
 * changer, et surtout pas créer un deuxième CIMENCAM.
 */

export type Verdict =
  | "NOUVEAU"
  | "ENRICHISSEMENT"
  | "IDENTIQUE"
  | "DOUBLON_FICHIER"
  /* Créerait une fiche, mais sans personne à joindre. Elle n'est pas versée :
     une entreprise que nul ne sait appeler n'est pas un prospect. Le verdict
     ne vise que les créations ; un enrichissement reste accepté, puisqu'il
     ajoute à une fiche qui existe déjà. */
  | "INCOMPLET";

export type Apport = {
  champ: ClientFieldKey | "emailSupplementaire" | "telephoneSupplementaire";
  valeurActuelle: string | null;
  valeurApportee: string;
  /** AJOUT : la base n'avait rien. DIVERGENCE : elle avait autre chose. */
  nature: "AJOUT" | "DIVERGENCE";
};

export type Rapprochement = {
  ligne: number | null;
  nom: string;
  verdict: Verdict;
  existant: { id: string; nom: string; proprietaire: string | null; visible: boolean } | null;
  /** Ce qui a permis de reconnaître la même entreprise. */
  motif: "EMAIL" | "NOM" | "TELEPHONE" | "SITE" | "DOMAINE" | null;
  apports: Apport[];
  /** Adresse de service plutôt que de personne, signalée sans rien bloquer. */
  emailGenerique: string | null;
  champs: Partial<Record<ClientFieldKey, string | number>>;
  emailsSupplementaires: string[];
  telephonesSupplementaires: string[];
  extrait?: string;
  /** Les valeurs de contact qui manquent, quand le verdict est INCOMPLET. */
  manquesContact?: ChampContact[];
};

type Repere = {
  id: string;
  nom: string;
  nomNormalise: string;
  email: string | null;
  telephone: string | null;
  domaineSite: string | null;
  proprietaireId: string | null;
  proprietaireNom: string | null;
  champs: Record<string, string | null>;
};

const CHAMPS_COMPARES: ClientFieldKey[] = [
  "adressePhysique", "ville", "pays", "siteWeb", "emailContact", "telephone",
  "nomContactInterne", "secteurActivite", "notes",
];

const domaineDuSite = (site: string | null): string | null => {
  if (!site) return null;
  const d = site
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
  return d.includes(".") ? d : null;
};

/**
 * L'index de la base, chargé une fois par import.
 *
 * Une requête par ligne de fichier multiplierait les allers-retours par le
 * nombre de clés d'identification, soit des milliers pour un fichier ordinaire.
 * La base tient quelques milliers de fiches réduites à cinq colonnes : la
 * charger entière coûte une requête et quelques mégaoctets. À revoir le jour
 * où une instance dépassera la centaine de milliers de clients, pas avant.
 */
export async function chargerIndex(): Promise<Repere[]> {
  const clients = await prisma.client.findMany({
    select: {
      id: true, nom: true, emailContact: true, telephone: true, siteWeb: true,
      adressePhysique: true, ville: true, pays: true, nomContactInterne: true,
      secteurActivite: true, notes: true, champsPersonnalises: true,
      proprietaireId: true,
      proprietaire: { select: { nomComplet: true } },
    },
  });

  return clients.map((c) => ({
    id: c.id,
    nom: c.nom,
    nomNormalise: normaliserNom(c.nom),
    email: c.emailContact?.toLowerCase() ?? null,
    telephone: c.telephone ?? null,
    domaineSite: domaineDuSite(c.siteWeb),
    proprietaireId: c.proprietaireId,
    proprietaireNom: c.proprietaire?.nomComplet ?? null,
    champs: {
      adressePhysique: c.adressePhysique, ville: c.ville, pays: c.pays,
      siteWeb: c.siteWeb, emailContact: c.emailContact, telephone: c.telephone,
      nomContactInterne: c.nomContactInterne, secteurActivite: c.secteurActivite,
      notes: c.notes,
      /* Les contacts secondaires déjà déposés par un import précédent : sans
         les relire, le même fichier réimporté les proposerait sans fin. */
      _supplementaires: JSON.stringify(
        (c.champsPersonnalises as Record<string, unknown> | null)?.contactsSupplementaires ?? []
      ),
    },
  }));
}

function trouver(fiche: FicheCandidate, index: Repere[]): { repere: Repere; motif: Rapprochement["motif"] } | null {
  const email = typeof fiche.champs.emailContact === "string" ? fiche.champs.emailContact.toLowerCase() : null;
  const nomNorm = normaliserNom(String(fiche.champs.nom ?? ""));
  const tel = typeof fiche.champs.telephone === "string" ? fiche.champs.telephone : null;
  const domaine = domaineDuSite(typeof fiche.champs.siteWeb === "string" ? fiche.champs.siteWeb : null);

  /* L'adresse d'abord : c'est le repère le plus sûr, y compris pour une boîte
     générique, « contact@cimencam.cm » ne désignant qu'une entreprise. Une
     adresse chez un fournisseur grand public est écartée : deux sociétés
     peuvent partager la même boîte gmail de leur gérant. */
  if (email) {
    const d = domaineDe(email);
    if (d && !estDomainePublic(d)) {
      const parEmail = index.find((r) => r.email === email);
      if (parEmail) return { repere: parEmail, motif: "EMAIL" };
    }
  }

  if (nomNorm) {
    const parNom = index.find((r) => r.nomNormalise === nomNorm);
    if (parNom) return { repere: parNom, motif: "NOM" };
  }

  if (tel) {
    const parTel = index.find((r) => r.telephone && memeTelephone(r.telephone, tel));
    if (parTel) return { repere: parTel, motif: "TELEPHONE" };
  }

  if (domaine) {
    const parSite = index.find((r) => r.domaineSite === domaine);
    if (parSite) return { repere: parSite, motif: "SITE" };
  }

  /* Dernier recours : le domaine de l'adresse. « contact@cimencam.cm » et
     « info@cimencam.cm » sont deux boîtes d'une même maison. Placé en dernier
     parce qu'un groupe fait parfois tenir plusieurs filiales sur un domaine
     unique : le verdict est montré à l'écran avant d'écrire, et c'est là que
     l'erreur se rattrape. */
  if (email) {
    const d = domaineDe(email);
    if (d && !estDomainePublic(d)) {
      const parDomaine = index.find((r) => r.email && domaineDe(r.email) === d);
      if (parDomaine) return { repere: parDomaine, motif: "DOMAINE" };
    }
  }

  return null;
}

function calculerApports(fiche: FicheCandidate, repere: Repere): Apport[] {
  const apports: Apport[] = [];
  const dejaSupplementaires: string[] = JSON.parse(repere.champs._supplementaires || "[]");

  for (const champ of CHAMPS_COMPARES) {
    const apportee = fiche.champs[champ];
    if (apportee === undefined || String(apportee).trim() === "") continue;
    const valeur = String(apportee).trim();
    const actuelle = repere.champs[champ];

    if (!actuelle || actuelle.trim() === "") {
      apports.push({ champ, valeurActuelle: null, valeurApportee: valeur, nature: "AJOUT" });
      continue;
    }

    const identique =
      champ === "telephone"
        ? memeTelephone(actuelle, valeur)
        : actuelle.trim().toLowerCase() === valeur.toLowerCase();
    if (!identique) {
      apports.push({ champ, valeurActuelle: actuelle, valeurApportee: valeur, nature: "DIVERGENCE" });
    }
  }

  /* Les contacts que la cellule portait en plus du premier. Ils n'ont pas de
     champ propre dans la fiche : ils rejoignent les contacts supplémentaires
     plutôt que d'écraser celui qui est en place. */
  for (const e of fiche.emailsSupplementaires) {
    if (repere.champs.emailContact?.toLowerCase() === e.toLowerCase()) continue;
    if (dejaSupplementaires.some((s) => s.toLowerCase() === e.toLowerCase())) continue;
    apports.push({ champ: "emailSupplementaire", valeurActuelle: null, valeurApportee: e, nature: "AJOUT" });
  }
  for (const tel of fiche.telephonesSupplementaires) {
    if (repere.champs.telephone && memeTelephone(repere.champs.telephone, tel)) continue;
    if (dejaSupplementaires.some((s) => memeTelephone(s, tel))) continue;
    apports.push({ champ: "telephoneSupplementaire", valeurActuelle: null, valeurApportee: tel, nature: "AJOUT" });
  }

  return apports;
}

/**
 * Le verdict de chaque fiche du fichier.
 *
 * L'index de la base est complété au fil de l'eau par les fiches nouvelles :
 * un fichier qui contient deux fois la même entreprise ne doit pas la créer
 * deux fois, et c'est un cas plus fréquent que le doublon avec la base.
 */
/** Une valeur de fichier peut arriver en nombre : le telephone, surtout. */
function texte(v: string | number | undefined): string | null {
  return v === undefined || v === null ? null : String(v);
}

export async function rapprocher(
  fiches: FicheCandidate[],
  moi: { id: string; role: string },
  voitTout: boolean
): Promise<Rapprochement[]> {
  const index = await chargerIndex();
  const resultats: Rapprochement[] = [];
  const vusDansLeFichier = new Map<string, number>();

  for (const fiche of fiches) {
    const nom = String(fiche.champs.nom ?? "").trim();
    const email = typeof fiche.champs.emailContact === "string" ? fiche.champs.emailContact : null;
    const emailGenerique = email && estEmailGenerique(email) ? email : null;

    const trouvaille = trouver(fiche, index);

    const base: Rapprochement = {
      ligne: fiche.ligne,
      nom,
      verdict: "NOUVEAU",
      existant: null,
      motif: null,
      apports: [],
      emailGenerique,
      champs: fiche.champs,
      emailsSupplementaires: fiche.emailsSupplementaires,
      telephonesSupplementaires: fiche.telephonesSupplementaires,
      extrait: fiche.extrait,
    };

    if (trouvaille) {
      const { repere, motif } = trouvaille;
      const apports = calculerApports(fiche, repere);
      /* Un repère ajouté par ce même fichier n'a pas d'identifiant en base :
         la ligne est alors un doublon interne, pas un enrichissement. */
      const interne = repere.id.startsWith("nouveau:");
      resultats.push({
        ...base,
        verdict: interne ? "DOUBLON_FICHIER" : apports.length > 0 ? "ENRICHISSEMENT" : "IDENTIQUE",
        existant: interne
          ? null
          : {
              id: repere.id,
              nom: repere.nom,
              proprietaire: repere.proprietaireNom,
              // Ce que le compte verra après coup : une fiche d'un autre
              // territoire reste hors de son portefeuille, même enrichie.
              visible: voitTout || repere.proprietaireId === moi.id,
            },
        motif,
        apports: interne ? [] : apports,
      });
      if (interne) vusDansLeFichier.set(repere.nomNormalise, (vusDansLeFichier.get(repere.nomNormalise) ?? 0) + 1);

      /* Le repère retient ce que cette ligne vient de lui donner. Sans cela, un
         fichier qui porte deux fois la même entreprise enrichissait la fiche
         sur la première ligne, puis ne la reconnaissait plus sur la seconde
         faute de retrouver le numéro qu'il venait lui-même d'apporter, et
         créait le doublon qu'on cherchait précisément à éviter. */
      for (const a of apports) {
        if (a.nature !== "AJOUT") continue;
        if (typeof a.champ === "string" && a.champ in repere.champs) {
          repere.champs[a.champ] = a.valeurApportee;
        }
        if (a.champ === "telephone") repere.telephone = a.valeurApportee;
        if (a.champ === "emailContact") repere.email = a.valeurApportee.toLowerCase();
        if (a.champ === "siteWeb") repere.domaineSite = domaineDuSite(a.valeurApportee);
      }
      continue;
    }

    /* La ligne creerait une fiche : elle doit porter de quoi joindre
       l'entreprise. Elle n'entre pas non plus dans l'index, sans quoi une
       seconde ligne complete de la meme entreprise serait prise pour le
       doublon d'une fiche qui ne sera jamais creee, et les deux se
       perdraient. */
    const manquesContact = manquesALaCreation({
      nomContactInterne: texte(fiche.champs.nomContactInterne),
      emailContact: texte(fiche.champs.emailContact),
      telephone: texte(fiche.champs.telephone),
    });
    if (manquesContact.length) {
      resultats.push({ ...base, verdict: "INCOMPLET", manquesContact });
      continue;
    }

    resultats.push(base);
    index.push({
      id: `nouveau:${resultats.length}`,
      nom,
      nomNormalise: normaliserNom(nom),
      email: email?.toLowerCase() ?? null,
      telephone: typeof fiche.champs.telephone === "string" ? fiche.champs.telephone : null,
      domaineSite: domaineDuSite(typeof fiche.champs.siteWeb === "string" ? fiche.champs.siteWeb : null),
      proprietaireId: moi.id,
      proprietaireNom: null,
      champs: { _supplementaires: "[]" },
    });
  }

  return resultats;
}
