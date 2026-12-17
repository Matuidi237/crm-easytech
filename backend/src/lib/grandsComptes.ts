/**
 * Le dispositif des grands comptes.
 *
 * Règle arrêtée par la direction commerciale, applicable au 1er janvier 2027.
 * Chaque commercial reçoit dix comptes à fort potentiel, désignés par le
 * responsable. Sans vente de sa part dans les trois mois, le compte passe en
 * arbitrage : le responsable le lui laisse quatre semaines de plus, une seule
 * fois, ou le confie à un collègue.
 *
 * Tout l'intérêt du dispositif tient à cette échéance. Elle est donc calculée
 * ici et nulle part ailleurs, et elle ne dort pas en base : un statut stocké
 * aurait exigé une tâche de nuit pour le faire basculer, et aurait menti entre
 * deux passages. Un compte échu doit se voir échu à l'instant où on ouvre la
 * page, pas le lendemain matin.
 */

export const MOIS_AVANT_ARBITRAGE = 3;
export const SEMAINES_DE_PROLONGATION = 4;
/** Ce que la direction attend par commercial. Un plafond indicatif, pas une barrière. */
export const COMPTES_PAR_COMMERCIAL = 10;

export type EtatGrandCompte =
  /** Le cycle court, l'échéance n'est pas atteinte. */
  | "EN_COURS"
  /** L'échéance approche : moins de trois semaines. Le commercial doit s'y remettre. */
  | "BIENTOT_ECHU"
  /** L'échéance est passée sans vente. Au responsable de trancher. */
  | "EN_ARBITRAGE"
  /** Sorti du dispositif, il reste dans la base centrale. */
  | "LIBERE";

/** Seuil d'alerte, en jours. Trois semaines laissent le temps d'agir. */
const JOURS_ALERTE = 21;

export function ajouterMois(date: Date, mois: number): Date {
  const d = new Date(date);
  const jour = d.getDate();
  d.setMonth(d.getMonth() + mois);
  /* Le 31 mai plus trois mois donnerait le 31 août, mais le 30 novembre plus
     trois mois tomberait sur un 30 février que JavaScript reporte au 2 mars.
     On ramène alors au dernier jour du mois visé, qui est la lecture qu'en
     fait n'importe quel commercial. */
  if (d.getDate() !== jour) d.setDate(0);
  return d;
}

export function ajouterSemaines(date: Date, semaines: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + semaines * 7);
  return d;
}

export type EntreeCalcul = {
  debutCycle: Date;
  prolongeJusquau: Date | null;
  libereLe: Date | null;
  /** Dernière vente du TITULAIRE à ce client, toutes dates confondues. */
  derniereVente: Date | null;
};

export type Echeance = {
  etat: EtatGrandCompte;
  /** Date à laquelle le compte part en arbitrage, s'il n'a pas été libéré. */
  echeance: Date | null;
  /** Négatif une fois l'échéance passée : c'est le retard. */
  joursRestants: number | null;
  /** Point de départ réel du cycle : l'attribution, ou la vente qui l'a relancé. */
  referenceCycle: Date | null;
  /** Vrai quand une vente a déjà remis le compteur à zéro au moins une fois. */
  relanceParUneVente: boolean;
  prolongeable: boolean;
};

/**
 * L'échéance d'un compte, et ce qu'il faut en conclure.
 *
 * Une vente relance le cycle pour trois mois pleins : le commercial doit
 * entretenir la relation, pas seulement décrocher une commande puis la
 * délaisser. Seules comptent les ventes postérieures au début du cycle, sans
 * quoi une commande d'il y a deux ans suffirait à garder un compte dormant.
 */
export function calculerEcheance(e: EntreeCalcul, maintenant = new Date()): Echeance {
  if (e.libereLe) {
    return {
      etat: "LIBERE",
      echeance: null,
      joursRestants: null,
      referenceCycle: null,
      relanceParUneVente: false,
      prolongeable: false,
    };
  }

  const venteUtile =
    e.derniereVente && e.derniereVente > e.debutCycle ? e.derniereVente : null;
  const reference = venteUtile ?? e.debutCycle;
  const parDefaut = ajouterMois(reference, MOIS_AVANT_ARBITRAGE);

  /* La prolongation ne raccourcit jamais : si une vente est tombée depuis, le
     cycle de trois mois qu'elle ouvre l'emporte sur les quatre semaines
     accordées par pitié. La plus lointaine des deux dates gagne. */
  const echeance =
    e.prolongeJusquau && e.prolongeJusquau > parDefaut ? e.prolongeJusquau : parDefaut;

  const joursRestants = Math.ceil((echeance.getTime() - maintenant.getTime()) / 86_400_000);

  const etat: EtatGrandCompte =
    joursRestants < 0 ? "EN_ARBITRAGE" : joursRestants <= JOURS_ALERTE ? "BIENTOT_ECHU" : "EN_COURS";

  return {
    etat,
    echeance,
    joursRestants,
    referenceCycle: reference,
    relanceParUneVente: venteUtile !== null,
    /* Une seule prolongation, c'est ce que veut dire « quatre semaines
       additionnelles au maximum ». Passé cela, le responsable transfère ou
       libère : laisser prolonger sans fin viderait la règle de son sens. */
    prolongeable: e.prolongeJusquau === null,
  };
}

/** La date jusqu'à laquelle une prolongation accordée aujourd'hui porte effet. */
export function dateDeProlongation(maintenant = new Date()): Date {
  /* Comptée depuis la décision, et non depuis l'échéance dépassée : un
     responsable qui arbitre avec dix jours de retard ne doit pas amputer
     d'autant le sursis qu'il accorde. */
  return ajouterSemaines(maintenant, SEMAINES_DE_PROLONGATION);
}
