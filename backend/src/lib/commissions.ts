/**
 * Règle de commissionnement.
 *
 * Un seul endroit décide de ce qu'un commercial touche. La règle est ici, et
 * nulle part ailleurs : la changer ne doit pas obliger à relire les routes.
 *
 * Choix retenu en décembre 2026 : la commission porte sur le CHIFFRE
 * D'AFFAIRES. Elle portait jusque-là sur le bénéfice, ce qui était plus juste
 * en théorie mais inapplicable en pratique : le commercial enregistre une
 * commande validée dans Zoho sans connaître le prix d'achat, que la direction
 * renseigne ensuite, et sa commission restait donc indéterminée pendant des
 * semaines. Une rémunération qu'on ne peut pas annoncer le jour de la vente
 * ne pilote aucun comportement.
 *
 * Ce que cela coûte, assumé : une vente à perte est désormais commissionnée
 * comme une vente rentable, et la masse versée suit le volume et non la
 * marge. C'est le prix d'un chiffre immédiat et vérifiable par celui qui le
 * touche. La surveillance de la rentabilité ne disparaît pas pour autant :
 * elle passe par la marge, qui reste calculée partout, simplement elle ne
 * commande plus la paie.
 *
 * Le taux dépend de la NATURE de ce qui est vendu, pas de la personne qui
 * vend. Un commercial reste libre de négocier un taux particulier, qui
 * remplace alors le barème ; à défaut, c'est le barème maison qui vaut, et
 * personne ne travaille sans règle le temps qu'on lui en fixe une.
 */

/** Nature de ce qui est vendu, reprise de l'enum Prisma. */
export type NatureVente = "MATERIEL" | "SERVICE";

/**
 * Barème maison, en pourcentage du chiffre d'affaires.
 *
 * Le service est mieux commissionné que le matériel parce qu'il se vend plus
 * difficilement et engage le commercial après la signature. Ces deux valeurs
 * sont la seule chose à toucher si EasyTech révise sa grille : écrans et
 * calculs les lisent toutes les deux ici.
 */
export const BAREME_PCT: Record<NatureVente, number> = {
  MATERIEL: 3,
  SERVICE: 5,
};

/** Repli quand la nature est inconnue : le taux le plus bas, jamais l'inverse. */
export const TAUX_PAR_DEFAUT_PCT = BAREME_PCT.MATERIEL;

/** Décimal Prisma, nombre, ou rien. */
export type Taux = { toString(): string } | number | null | undefined;

/** Barème applicable à une nature, quoi qu'on lui passe. */
export function tauxBareme(nature: NatureVente | null | undefined): number {
  return nature && nature in BAREME_PCT ? BAREME_PCT[nature] : TAUX_PAR_DEFAUT_PCT;
}

/**
 * Taux réellement appliqué : celui négocié sur le compte, sinon le barème.
 *
 * Un taux explicite de zéro est respecté : il peut résulter d'une décision,
 * et le remplacer par le barème attribuerait une commission que personne n'a
 * accordée. Seule son absence déclenche le repli.
 *
 * Un taux négocié écrase le barème des deux natures. C'est voulu : un accord
 * particulier se signe sur un chiffre unique, et faire cohabiter un accord
 * personnel avec une grille par nature produirait des promesses que personne
 * ne saurait recalculer.
 */
export function tauxEffectif(nature: NatureVente | null | undefined, taux: Taux): number {
  if (taux === null || taux === undefined) return tauxBareme(nature);
  const n = Number(taux);
  return Number.isFinite(n) ? n : tauxBareme(nature);
}

/**
 * Commission due sur une vente.
 *
 * L'assiette est le montant vendu, quantité comprise. Elle est connue dès la
 * saisie, ce qui est tout l'intérêt : la commission s'annonce le jour même et
 * ne dépend plus d'un prix d'achat que le commercial n'a pas.
 *
 * Jamais un montant négatif. Le cas ne se présente plus guère sur une
 * assiette de chiffre d'affaires, mais un avoir saisi en négatif ne doit pas
 * se transformer en dette du commercial.
 */
export function commissionDe(
  assiette: number,
  nature: NatureVente | null | undefined,
  taux: Taux
): number {
  return Math.round(Math.max(0, assiette) * (tauxEffectif(nature, taux) / 100));
}

/**
 * Assiette ventilée par nature, telle que l'accumulent les routes de synthèse.
 *
 * C'est du chiffre d'affaires depuis que la commission porte dessus. Le nom
 * le dit : « beneficeParNature » aurait continué de désigner un bénéfice dans
 * tout le code alors qu'on y range autre chose, et c'est exactement ainsi
 * qu'une règle de paie se recalcule un jour sur la mauvaise colonne.
 */
export type AssietteParNature = Record<NatureVente, number>;

export function assietteVide(): AssietteParNature {
  return { MATERIEL: 0, SERVICE: 0 };
}

/**
 * Commission d'un cumul de ventes.
 *
 * Depuis que le taux dépend de la nature, un total ne suffit plus à retrouver
 * une commission : il faut la ventilation. Les routes de synthèse accumulent
 * donc l'assiette par nature et passent par ici.
 *
 * L'arrondi se fait sur le cumul, là où le relevé détaillé arrondit vente par
 * vente : les deux peuvent différer de quelques francs sur un gros volume.
 * C'est assumé, le relevé détaillé faisant foi puisque c'est lui qu'on verse.
 */
export function commissionCumulee(assiettes: AssietteParNature, taux: Taux): number {
  return (
    commissionDe(assiettes.MATERIEL, "MATERIEL", taux) +
    commissionDe(assiettes.SERVICE, "SERVICE", taux)
  );
}
