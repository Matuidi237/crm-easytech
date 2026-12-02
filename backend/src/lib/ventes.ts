/**
 * Lecture d'une ligne de vente.
 *
 * Chez EasyTech, le devis part de Zoho et le commercial qui enregistre la
 * commande ne connaît pas le prix d'achat : seule la direction en dispose.
 * Une vente entre donc en base avec son chiffre d'affaires et, souvent, sans
 * son coût.
 *
 * Tout l'enjeu tient dans la conséquence : un coût absent n'est pas un coût
 * nul. Le traiter comme zéro afficherait une marge de 100 % et un classement
 * à la rentabilité faux. Ce fichier existe pour que cette distinction se
 * fasse au même endroit partout, plutôt que d'être refaite, et oubliée, à
 * chaque route.
 *
 * La commission, elle, ne dépend plus du coût depuis décembre 2026 : elle
 * porte sur le chiffre d'affaires. Marge et commission ont donc cessé de se
 * suivre, et c'est volontaire.
 */

import { assietteVide, commissionCumulee, type AssietteParNature, type Taux } from "./commissions.js";

/** Décimal Prisma, nombre, ou rien. */
type Montant = { toString(): string } | number | null | undefined;

const nb = (v: Montant) => (v === null || v === undefined ? 0 : Number(v));

export type LigneVente = {
  prixVente: Montant;
  prixAchat: Montant;
  quantite: number;
  nature?: "MATERIEL" | "SERVICE";
};

/** Chiffre d'affaires de la ligne. Toujours connu. */
export function montantDe(v: LigneVente): number {
  return nb(v.prixVente) * v.quantite;
}

/** Vrai quand le coût a été renseigné, fût-il nul. */
export function coutConnu(v: LigneVente): boolean {
  return v.prixAchat !== null && v.prixAchat !== undefined;
}

/**
 * Marge de la ligne, ou null tant que le coût manque.
 *
 * Un coût explicitement à zéro est respecté : il arrive qu'une prestation ne
 * coûte rien d'autre que du temps déjà payé, et le remplacer par « inconnu »
 * retirerait des chiffres justes.
 */
export function margeDe(v: LigneVente): number | null {
  if (!coutConnu(v)) return null;
  return (nb(v.prixVente) - nb(v.prixAchat)) * v.quantite;
}

/**
 * Cumul d'un ensemble de ventes.
 *
 * Deux assiettes coexistent, et c'est le point à ne pas perdre de vue :
 * « ca » porte tout ce qui a été vendu, « caEvalue » seulement ce dont on
 * connaît le coût. Le taux de marge se calcule sur la seconde, faute de quoi
 * chaque vente non complétée ferait mécaniquement baisser un taux qui n'a
 * pourtant pas bougé.
 */
export type Cumul = {
  ca: number;
  nbVentes: number;
  quantite: number;
  caEvalue: number;
  benefice: number;
  nbVentesEvaluees: number;
  /* L'assiette des commissions, ventilée par nature. Du chiffre d'affaires,
     et non du bénéfice : elle se remplit donc à chaque ligne, y compris
     celles dont le coût manque encore. C'est tout l'objet du changement, une
     commission ne dépend plus d'un prix d'achat que le vendeur n'a pas. */
  caParNature: AssietteParNature;
};

export function cumulVide(): Cumul {
  return {
    ca: 0,
    nbVentes: 0,
    quantite: 0,
    caEvalue: 0,
    benefice: 0,
    nbVentesEvaluees: 0,
    caParNature: assietteVide(),
  };
}

/** Ajoute une ligne au cumul, en rangeant ce qui est connu de ce qui ne l'est pas. */
export function ajouter(c: Cumul, v: LigneVente): Cumul {
  const montant = montantDe(v);
  c.ca += montant;
  c.nbVentes += 1;
  c.quantite += v.quantite;
  /* Hors du test sur la marge, contrairement à avant : l'assiette des
     commissions ne dépend plus du coût, et la laisser dans la branche
     « chiffré » aurait silencieusement privé de commission toute vente en
     attente de son prix d'achat. */
  if (v.nature) c.caParNature[v.nature] += montant;

  const marge = margeDe(v);
  if (marge !== null) {
    c.caEvalue += montant;
    c.benefice += marge;
    c.nbVentesEvaluees += 1;
  }
  return c;
}

/**
 * Taux de marge, ou null quand aucune vente n'est encore chiffrée.
 *
 * Null et non zéro : « 0 % » se lit comme une marge nulle, c'est-à-dire une
 * information, alors qu'on n'en a aucune.
 */
export function margePct(c: Cumul): number | null {
  if (c.caEvalue <= 0) return null;
  return Math.round((c.benefice / c.caEvalue) * 100);
}

/** Commission due sur le cumul, chaque nature à son taux. */
export function commissionDuCumul(c: Cumul, taux: Taux): number {
  return commissionCumulee(c.caParNature, taux);
}

/** Ce qui attend encore un coût, pour le dire plutôt que de le taire. */
export function resteAChiffrer(c: Cumul): { nbVentes: number; ca: number } {
  return { nbVentes: c.nbVentes - c.nbVentesEvaluees, ca: Math.round(c.ca - c.caEvalue) };
}
