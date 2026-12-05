import type { PeriodeObjectif } from "./api";

/**
 * Les bornes d'une période d'objectif, pour les ANNONCER à la saisie.
 *
 * Le serveur reste la référence : c'est « backend/src/lib/periodes.ts » qui
 * calcule la fenêtre retenue, et lui seul. Ce module ne sert qu'à montrer, au
 * moment où l'encadrant choisit, ce que son choix va recouvrir.
 *
 * Sans cette annonce, « Trimestre » plus une date au 15 décembre produisait
 * silencieusement un objectif d'octobre à décembre, déjà écoulé aux deux
 * tiers, et personne ne le voyait avant de lire le taux d'atteinte. Le risque
 * de divergence entre les deux calculs est assumé : une bordure fausse ici
 * s'affiche, elle ne corrompt rien, là où ne rien afficher laissait l'erreur
 * passer en base.
 *
 * Les règles reprises : la semaine commence le lundi, le trimestre au mois 1,
 * 4, 7 ou 10, le semestre en janvier ou en juillet.
 */

function minuit(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function debutDe(periode: PeriodeObjectif, reference: Date): Date {
  const d = minuit(reference);
  switch (periode) {
    case "JOUR":
      return d;
    case "SEMAINE": {
      const j = minuit(d);
      /* getDay() renvoie 0 pour dimanche : celui-ci appartient à la semaine
         qui s'achève, pas à celle qui commence. */
      j.setDate(j.getDate() - ((j.getDay() + 6) % 7));
      return j;
    }
    case "MOIS":
      return new Date(d.getFullYear(), d.getMonth(), 1);
    case "TRIMESTRE":
      return new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1);
    case "SEMESTRE":
      return new Date(d.getFullYear(), d.getMonth() < 6 ? 0 : 6, 1);
    case "ANNEE":
      return new Date(d.getFullYear(), 0, 1);
  }
}

/**
 * Premier et DERNIER jour de la période, tous deux inclus.
 *
 * Le serveur raisonne sur une borne droite ouverte, qui est juste pour
 * comparer des dates et illisible pour un humain : « jusqu'au 1er janvier »
 * se comprend comme un jour de plus. On retranche donc un jour pour
 * l'affichage.
 */
export function bornesDe(periode: PeriodeObjectif, reference: Date): { debut: Date; fin: Date } {
  const debut = debutDe(periode, reference);
  const fin = new Date(debut);
  switch (periode) {
    case "JOUR":
      fin.setDate(fin.getDate() + 1);
      break;
    case "SEMAINE":
      fin.setDate(fin.getDate() + 7);
      break;
    case "MOIS":
      fin.setMonth(fin.getMonth() + 1);
      break;
    case "TRIMESTRE":
      fin.setMonth(fin.getMonth() + 3);
      break;
    case "SEMESTRE":
      fin.setMonth(fin.getMonth() + 6);
      break;
    case "ANNEE":
      fin.setFullYear(fin.getFullYear() + 1);
      break;
  }
  fin.setDate(fin.getDate() - 1);
  return { debut, fin };
}
