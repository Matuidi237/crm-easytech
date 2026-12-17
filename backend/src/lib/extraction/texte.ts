import {
  emailsDe,
  estEmail,
  paysReconnu,
  ressembleAUnNomEntreprise,
  telephonesDe,
  urlsDe,
} from "./motifs.js";
import type { FicheCandidate } from "./types.js";

/**
 * Tirer des fiches d'un document écrit en prose.
 *
 * Un Word ou un PDF de commercial n'a pas de colonnes : c'est une liste de
 * contacts, un compte rendu de salon, une page de signature. Le repère le plus
 * sûr y est le moyen de contact. On découpe donc le texte en blocs, et un bloc
 * ne devient une fiche que s'il porte au moins un courriel ou un numéro : sans
 * cela, toute ligne de titre deviendrait un client.
 *
 * C'est une lecture par indices, pas une compréhension. Elle réussit sur les
 * listes et les annuaires, et reste pauvre sur un texte suivi. L'écran annonce
 * donc toujours ce qui a été tiré du document, pour relecture avant écriture.
 */

/** Blocs séparés par une ligne vide, ou par un changement net de sujet. */
function decouperEnBlocs(texte: string): string[] {
  const lignes = texte
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim());

  const blocs: string[][] = [];
  let courant: string[] = [];
  let contactVu = false;

  for (const ligne of lignes) {
    if (ligne === "") {
      if (courant.length) blocs.push(courant);
      courant = [];
      contactVu = false;
      continue;
    }

    const porteContact = emailsDe(ligne).length > 0 || telephonesDe(ligne).length > 0;
    /* Un deuxième contact après un premier, sans ligne vide entre les deux :
       la liste est collée, on coupe avant la nouvelle entrée. Sinon un annuaire
       sans interligne donnerait une seule fiche de cent contacts. */
    if (contactVu && porteContact && ressembleAUnNomEntreprise(ligne)) {
      blocs.push(courant);
      courant = [];
      contactVu = false;
    }

    courant.push(ligne);
    if (porteContact) contactVu = true;
  }
  if (courant.length) blocs.push(courant);

  return blocs.map((b) => b.join("\n")).filter((b) => b.trim() !== "");
}

function ficheDepuisBloc(bloc: string): FicheCandidate | null {
  const emails = [...new Set(emailsDe(bloc))];
  const telephones = [...new Set(telephonesDe(bloc))];
  if (emails.length === 0 && telephones.length === 0) return null;

  const lignes = bloc.split("\n").map((l) => l.trim()).filter(Boolean);

  /* Le nom : la première ligne qui ressemble à une raison sociale et qui ne
     porte pas elle-même le contact. Une ligne porteuse d'une forme juridique
     l'emporte sur une ligne quelconque, même placée plus bas : « Jean Dupont /
     CIMENCAM SA » doit donner CIMENCAM. */
  const candidats = lignes.filter(
    (l) => !estEmail(l) && emailsDe(l).length === 0 && ressembleAUnNomEntreprise(l)
  );
  const avecForme = candidats.find((l) =>
    /\b(sarl|sa|sas|suarl|gie|ets|ltd|plc|llc|inc|gmbh|holding|group|groupe|cie|compagnie)\b/i.test(l)
  );
  const nom = avecForme ?? candidats[0];
  if (!nom) return null;

  const fiche: FicheCandidate = {
    ligne: null,
    champs: { nom },
    emailsSupplementaires: emails.slice(1),
    telephonesSupplementaires: telephones.slice(1),
    extrait: bloc.length > 400 ? bloc.slice(0, 400) + "..." : bloc,
  };

  if (emails[0]) fiche.champs.emailContact = emails[0];
  if (telephones[0]) fiche.champs.telephone = telephones[0];

  /* Les adresses mail sont retirées du texte avant d'y chercher les sites :
     « pierre.nkolo@nkolofils.cm » contient un domaine qui ressemble à une URL,
     et écarter toute URL présente dans un courriel faisait perdre le vrai site
     « www.nkolofils.cm » écrit juste en dessous. */
  const sansEmails = emails.reduce((t, e) => t.split(e).join(" "), bloc.toLowerCase());
  const sites = urlsDe(sansEmails);
  if (sites[0]) fiche.champs.siteWeb = sites[0];

  for (const l of lignes) {
    const p = paysReconnu(l);
    if (p) {
      fiche.champs.pays = p;
      break;
    }
  }

  return fiche;
}

export function fichesDepuisTexte(texte: string): FicheCandidate[] {
  const fiches: FicheCandidate[] = [];
  for (const bloc of decouperEnBlocs(texte)) {
    const f = ficheDepuisBloc(bloc);
    if (f) fiches.push(f);
  }
  return fiches;
}

/**
 * Tableaux d'un document Word, récupérés depuis le HTML de mammoth.
 *
 * Un commercial met souvent sa liste dans un tableau Word plutôt que dans un
 * tableur. Lu comme de la prose, ce tableau donnerait n'importe quoi ; lu comme
 * des colonnes, il passe par la même reconnaissance que les fichiers Excel.
 */
export function tableauxDepuisHtml(html: string): { headers: string[]; rows: Record<string, unknown>[] }[] {
  const tableaux: { headers: string[]; rows: Record<string, unknown>[] }[] = [];
  const blocsTables = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];

  for (const table of blocsTables) {
    const lignes = table.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
    const cellules = lignes.map((tr) =>
      (tr.match(/<t[hd][\s\S]*?<\/t[hd]>/gi) ?? []).map((td) =>
        td
          .replace(/<[^>]+>/g, " ")
          .replace(/&nbsp;/g, " ")
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&#39;|&apos;/g, "'")
          .replace(/&quot;/g, '"')
          .replace(/\s+/g, " ")
          .trim()
      )
    );
    if (cellules.length < 2) continue;

    const headers = cellules[0].map((h, i) => h || `Colonne ${i + 1}`);
    const rows = cellules.slice(1).map((ligne) => {
      const row: Record<string, unknown> = {};
      headers.forEach((h, i) => (row[h] = ligne[i] ?? ""));
      return row;
    });
    tableaux.push({ headers, rows });
  }

  return tableaux;
}
