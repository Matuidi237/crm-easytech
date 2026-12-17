import Papa from "papaparse";
import * as XLSX from "xlsx";
import { fichesDepuisTableau, reconnaitreColonnes } from "./tabulaire.js";
import { ressembleAUnNomEntreprise } from "./motifs.js";
import { fichesDepuisTexte, tableauxDepuisHtml } from "./texte.js";
import type { Diagnostic, Extraction, FicheCandidate } from "./types.js";

/**
 * Lire un fichier déposé, quel qu'il soit, et en tirer des fiches clients.
 *
 * Tout se passe sur le serveur, sans service externe : décision de décembre
 * 2026, le portefeuille client ne sort pas de la machine. Cela fixe la limite
 * honnête de ce module : il lit ce qui est écrit, il ne devine pas ce qui est
 * dessiné. Un PDF scanné ou une photo sont refusés en clair plutôt que
 * silencieusement vidés.
 */

const extensionDe = (nom: string) => (nom.toLowerCase().split(".").pop() ?? "").trim();

export async function extraireFiches(
  buffer: Buffer,
  nomFichier: string,
  mimetype: string
): Promise<Extraction> {
  const ext = extensionDe(nomFichier);
  const diagnostics: Diagnostic[] = [];

  if (["png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "heic"].includes(ext) || mimetype.startsWith("image/")) {
    throw new ErreurFormat("format.image");
  }

  if (ext === "json" || mimetype === "application/json") {
    const data = JSON.parse(buffer.toString("utf-8"));
    const rows: Record<string, unknown>[] = Array.isArray(data) ? data : [data];
    const headers = [...new Set(rows.flatMap((r) => Object.keys(r ?? {})))];
    return depuisTableau("json", headers, rows, diagnostics);
  }

  if (ext === "csv" || ext === "tsv" || mimetype === "text/csv") {
    const texte = decoder(buffer);
    const res = Papa.parse<Record<string, unknown>>(texte, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: false,
    });
    return depuisTableau(ext, res.meta.fields ?? [], res.data, diagnostics);
  }

  if (ext === "xlsx" || ext === "xls" || ext === "xlsm" || mimetype.includes("spreadsheet")) {
    const classeur = XLSX.read(buffer, { type: "buffer" });
    /* Toutes les feuilles, et non la première seulement : l'ancien lecteur
       ignorait les suivantes sans le dire, et un fichier « Clients » dont le
       deuxième onglet porte le Gabon arrivait amputé. */
    const parFeuille = classeur.SheetNames.map((nom) => ({
      nom,
      rows: XLSX.utils.sheet_to_json<Record<string, unknown>>(classeur.Sheets[nom], { defval: "" }),
    })).filter((f) => f.rows.length > 0);

    if (parFeuille.length === 0) return vide("xlsx", diagnostics);

    const fiches: FicheCandidate[] = [];
    const lignesSansNom: number[] = [];
    let colonnes: Extraction["colonnes"];
    let retenues = 0;
    let ecartees = 0;

    for (const feuille of parFeuille) {
      const headers = [...new Set(feuille.rows.flatMap((r) => Object.keys(r)))];
      const part = depuisTableau("xlsx", headers, feuille.rows, []);

      /* Un classeur porte souvent un onglet « Instructions », « Légende » ou
         « Récapitulatif » à côté de sa liste. Ses lignes ont une première
         colonne textuelle, donc elles passaient pour des raisons sociales et
         chaque phrase de la notice devenait un client. Une feuille n'est
         retenue que si ses noms ressemblent vraiment à des entreprises.
         Le contrôle ne vaut que pour les classeurs à plusieurs feuilles :
         sur une feuille unique, mieux vaut tout proposer et laisser l'écran
         montrer ce qui en sort. */
      if (parFeuille.length > 1 && !ressembleAUneListeDeClients(part.fiches)) {
        ecartees++;
        continue;
      }

      retenues++;
      fiches.push(...part.fiches);
      lignesSansNom.push(...part.lignesSansNom);
      colonnes ??= part.colonnes;
    }

    if (parFeuille.length > 1) {
      diagnostics.push({
        niveau: "info",
        cle: ecartees > 0 ? "extraction.feuillesEcartees" : "extraction.plusieursFeuilles",
        valeurs: { n: retenues, ecartees },
      });
    }
    return { format: "xlsx", fiches, diagnostics, colonnes, lignesSansNom };
  }

  if (ext === "docx") {
    const mammoth = await import("mammoth");
    const { value: html } = await mammoth.convertToHtml({ buffer });
    const tableaux = tableauxDepuisHtml(html);

    if (tableaux.length > 0) {
      const fiches: FicheCandidate[] = [];
      const lignesSansNom: number[] = [];
      let colonnes: Extraction["colonnes"];
      for (const t of tableaux) {
        const part = depuisTableau("docx", t.headers, t.rows, []);
        fiches.push(...part.fiches);
        lignesSansNom.push(...part.lignesSansNom);
        colonnes ??= part.colonnes;
      }
      if (fiches.length > 0) {
        diagnostics.push({ niveau: "info", cle: "extraction.tableauWord", valeurs: { n: tableaux.length } });
        return { format: "docx", fiches, diagnostics, colonnes, lignesSansNom };
      }
    }

    const { value: texte } = await mammoth.extractRawText({ buffer });
    return depuisProse("docx", texte, diagnostics);
  }

  if (ext === "doc") {
    // Le format binaire d'avant 2007 n'est pas lisible sans convertisseur.
    throw new ErreurFormat("format.docAncien");
  }

  if (ext === "pdf" || mimetype === "application/pdf") {
    const texte = await texteDuPdf(buffer);
    if (texte.replace(/\s/g, "").length < 40) {
      // Un PDF sans texte est une image dans une enveloppe PDF.
      throw new ErreurFormat("format.pdfScanne");
    }
    return depuisProse("pdf", texte, diagnostics);
  }

  if (ext === "txt" || ext === "md" || mimetype.startsWith("text/")) {
    return depuisProse(ext || "txt", decoder(buffer), diagnostics);
  }

  throw new ErreurFormat("format.inconnu");
}

/**
 * Cette feuille est-elle une liste de clients, ou autre chose ?
 *
 * Le juge est la raison sociale : une liste d'entreprises en porte de vraies,
 * une notice ou un tableau de totaux porte des phrases et des libellés. La
 * moitié suffit, pour ne pas écarter une liste qui compte quelques intitulés
 * inhabituels.
 */
function ressembleAUneListeDeClients(fiches: FicheCandidate[]): boolean {
  if (fiches.length === 0) return false;
  const vraisNoms = fiches.filter((f) => ressembleAUnNomEntreprise(String(f.champs.nom ?? ""))).length;
  if (vraisNoms / fiches.length < 0.5) return false;
  /* Une liste de clients porte au moins une coordonnée quelque part. Une
     colonne de libellés sans le moindre contact n'est pas un portefeuille. */
  return fiches.some((f) => Object.keys(f.champs).some((c) => c !== "nom"));
}

export class ErreurFormat extends Error {
  constructor(public cle: string) {
    super(cle);
    this.name = "ErreurFormat";
  }
}

/**
 * Les fichiers de la région arrivent souvent en Windows-1252 : un CSV exporté
 * d'un vieux logiciel comptable y écrit « Société » que l'UTF-8 rend
 * « Soci�t� ». On s'en remet au repère de l'octet invalide.
 */
function decoder(buffer: Buffer): string {
  const utf8 = buffer.toString("utf-8");
  if (!utf8.includes("�")) return utf8.replace(/^﻿/, "");
  return buffer.toString("latin1");
}

function depuisTableau(
  format: string,
  headers: string[],
  rows: Record<string, unknown>[],
  diagnostics: Diagnostic[]
): Extraction {
  const { mapping, motifs } = reconnaitreColonnes(headers, rows);
  const { fiches, lignesSansNom } = fichesDepuisTableau(headers, rows, mapping);

  const colonnes = headers.map((h) => ({ entete: h, champ: mapping[h], motif: motifs[h] }));
  const ignorees = colonnes.filter((c) => !c.champ).length;
  if (ignorees > 0) {
    diagnostics.push({ niveau: "info", cle: "extraction.colonnesIgnorees", valeurs: { n: ignorees } });
  }
  if (!colonnes.some((c) => c.champ === "nom")) {
    diagnostics.push({ niveau: "erreur", cle: "extraction.sansColonneNom" });
  }

  return { format, fiches, diagnostics, colonnes, lignesSansNom };
}

function depuisProse(format: string, texte: string, diagnostics: Diagnostic[]): Extraction {
  const fiches = fichesDepuisTexte(texte);
  diagnostics.push({ niveau: "attention", cle: "extraction.lectureProse", valeurs: { n: fiches.length } });
  if (fiches.length === 0) diagnostics.push({ niveau: "erreur", cle: "extraction.proseSansContact" });
  return { format, fiches, diagnostics, lignesSansNom: [] };
}

function vide(format: string, diagnostics: Diagnostic[]): Extraction {
  diagnostics.push({ niveau: "erreur", cle: "extraction.fichierVide" });
  return { format, fiches: [], diagnostics, lignesSansNom: [] };
}

/** Texte d'un PDF natif, page par page, via le moteur de Mozilla. */
async function texteDuPdf(buffer: Buffer): Promise<string> {
  const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
  /* La tâche de chargement est gardée : c'est elle qui porte destroy(), et non
     le document résolu. Appeler doc.destroy() levait « doc.destroy is not a
     function » APRÈS que tout le texte ait été lu, et un PDF parfaitement
     lisible repartait en erreur technique. */
  const tache = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    // Un PDF importé est une donnée, pas un programme : ni polices distantes,
    // ni exécution de ce qu'il transporte.
    isEvalSupported: false,
    disableFontFace: true,
  });
  const doc = await tache.promise;

  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const contenu = await page.getTextContent();
    /* Les éléments arrivent par position, sans retours à la ligne. On recompose
       les lignes par leur ordonnée, sinon tout le document devient un seul
       paragraphe et le découpage en blocs n'a plus de prise. */
    const parLigne = new Map<number, string[]>();
    for (const item of contenu.items as { str: string; transform: number[] }[]) {
      if (!item.str.trim()) continue;
      const y = Math.round(item.transform[5]);
      if (!parLigne.has(y)) parLigne.set(y, []);
      parLigne.get(y)!.push(item.str);
    }
    /* Un PDF n'a pas de ligne vide : le blanc entre deux paragraphes est une
       absence, pas un caractère. Sans cette reconstitution, un annuaire de
       trois entreprises arrivait en un seul bloc et ne donnait qu'une fiche,
       dont le nom était le titre du document. L'écart vertical courant sert
       d'étalon : au-delà de la moitié en plus, le document a change de sujet. */
    const rangs = [...parLigne.entries()].sort((a, b) => b[0] - a[0]);
    const ecarts = rangs.slice(1).map(([y], i) => rangs[i][0] - y);
    const tries = [...ecarts].sort((a, b) => a - b);
    const interligne = tries.length ? tries[Math.floor(tries.length / 2)] : 0;

    const lignes: string[] = [];
    rangs.forEach(([y, mots], i) => {
      if (i > 0 && interligne > 0 && rangs[i - 1][0] - y > interligne * 1.5) lignes.push("");
      lignes.push(mots.join(" ").replace(/\s+/g, " ").trim());
    });
    pages.push(lignes.join("\n"));
    page.cleanup();
  }
  /* La libération est du ménage : si elle échoue, le texte est déjà lu et
     l'import doit aboutir. Une erreur ici ne regarde pas le commercial. */
  try {
    await tache.destroy();
  } catch {
    /* sans effet sur le résultat */
  }
  return pages.join("\n\n");
}
