import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { avec, perimetreVendeurs, perimetreVentes } from "../lib/perimetreVentes.js";
import { estEnRetard, jourCalendaire } from "../lib/cotations.js";
import { requirePermission } from "../lib/auth.js";
import { margeDe, montantDe } from "../lib/ventes.js";
import { fenetreDe, partEcoulee } from "../lib/periodes.js";
import { isoDe } from "../lib/paysIso.js";
import { valeurPonderee } from "../lib/pipeline.js";
import {
  BAREME_PCT,
  assietteVide,
  commissionCumulee,
  commissionDe,
  type AssietteParNature,
} from "../lib/commissions.js";

export const directionRouter = Router();

/**
 * Indicateurs de direction.
 *
 * Tout se calcule à partir de la table Vente, seule source qui sache QUAND,
 * PAR QUI et SUR QUOI le chiffre d'affaires a été réalisé. Le champ
 * « chiffreAffaires » porté par les fiches clients ne sert pas ici : c'est un
 * montant global saisi lors des imports, sans date ni ventilation, et
 * l'additionner aux ventes compterait deux fois les mêmes euros.
 *
 * Les montants sont en XAF, entiers : la devise n'a pas de sous-unité en
 * usage courant, afficher des centimes serait faux.
 */

/** Les Decimal de Prisma arrivent en objet ; on les ramène à un nombre. */
const nb = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

/** Premier jour du mois courant, puis du mois precedent. */
function bornesMensuelles(reference = new Date()) {
  const debutMois = new Date(reference.getFullYear(), reference.getMonth(), 1);
  const debutMoisPrecedent = new Date(reference.getFullYear(), reference.getMonth() - 1, 1);
  return { debutMois, debutMoisPrecedent };
}

/**
 * Variation en pourcentage d'une periode a l'autre.
 *
 * Renvoie null quand la periode de reference est vide : afficher « +100% »
 * parce qu'on partait de zero ne veut rien dire, et « 0% » serait faux.
 * L'interface affiche alors « pas de comparaison » plutot qu'un chiffre.
 */
function variation(actuel: number, precedent: number): number | null {
  if (precedent <= 0) return null;
  return Math.round(((actuel - precedent) / precedent) * 100);
}

directionRouter.get("/tableau-de-bord", async (req, res) => {
  /* Le responsable commercial ne voit que son équipe : ses indicateurs
     répondent à « où en est mon équipe », pas à « où en est l'entreprise ».
     Null pour la direction, qui voit tout. */
  const perimetre = await perimetreVentes(req.utilisateur!);
  const ou = perimetre ?? undefined;
  const nbVentes = await prisma.vente.count({ where: ou });

  if (nbVentes === 0) {
    // Aucune vente : on le dit, plutôt que de renvoyer des zéros qui se
    // liraient comme un mauvais trimestre.
    return res.json({
      aDesVentes: false,
      nbVentes: 0,
      chiffreAffaires: 0,
      meilleurVendeur: null,
      meilleurProduit: null,
      beneficeMoyen: null,
      margeMoyennePct: null,
      nbClientsFactures: 0,
      variations: { chiffreAffaires: null, nbVentes: null, beneficeMoyen: null },
    });
  }

  const ventes = await prisma.vente.findMany({
    where: ou,
    select: {
      clientId: true,
      vendeurId: true,
      vendeurNom: true,
      produit: true,
      quantite: true,
      prixAchat: true,
      prixVente: true,
      dateVente: true,
    },
  });

  const { debutMois, debutMoisPrecedent } = bornesMensuelles();
  /* Deux compteurs paralleles pour la comparaison mois a mois. Le mois en
     cours est incomplet par nature : l'interface le dit, plutot que de laisser
     croire a une chute le 2 du mois. */
  const moisCourant = { ca: 0, caEvalue: 0, benefice: 0, nbVentes: 0 };
  const moisPrecedent = { ca: 0, caEvalue: 0, benefice: 0, nbVentes: 0 };

  let chiffreAffaires = 0;
  let coutTotal = 0;
  /* Assiette du taux de marge : le chiffre d'affaires des seules ventes dont
     le coût est connu. Le rapporter au chiffre d'affaires total ferait baisser
     le taux à chaque commande en attente, sans que rien n'ait changé. */
  let caEvalue = 0;
  let ventesSansCout = 0;
  const parVendeur = new Map<string, { nom: string; ca: number; nbVentes: number }>();
  const parProduit = new Map<string, { nbVentes: number; ca: number }>();
  const clientsFactures = new Set<string>();

  for (const v of ventes) {
    const montant = montantDe(v);
    /* Null tant que le prix d'achat n'a pas été renseigné. La vente compte
       alors dans le chiffre d'affaires, jamais dans la marge : la compter pour
       nulle afficherait une rentabilité de 100 %. */
    const marge = margeDe(v);
    chiffreAffaires += montant;
    if (marge !== null) {
      caEvalue += montant;
      coutTotal += montant - marge;
    } else {
      ventesSansCout += 1;
    }

    const periode =
      v.dateVente >= debutMois ? moisCourant : v.dateVente >= debutMoisPrecedent ? moisPrecedent : null;
    if (periode) {
      periode.ca += montant;
      if (marge !== null) {
        periode.caEvalue += montant;
        periode.benefice += marge;
      }
      periode.nbVentes += 1;
    }

    // Un vendeur dont le compte a été supprimé garde sa ligne, sous son nom.
    const cleVendeur = v.vendeurId ?? `nom:${v.vendeurNom}`;
    const vendeur = parVendeur.get(cleVendeur) ?? { nom: v.vendeurNom, ca: 0, nbVentes: 0 };
    vendeur.ca += montant;
    vendeur.nbVentes += 1;
    parVendeur.set(cleVendeur, vendeur);

    const produit = parProduit.get(v.produit) ?? { nbVentes: 0, ca: 0 };
    // « Occurrence de vente » : on compte les ventes, pas les quantités.
    // Dix licences vendues d'un coup restent une occurrence.
    produit.nbVentes += 1;
    produit.ca += montant;
    parProduit.set(v.produit, produit);

    if (v.clientId) clientsFactures.add(v.clientId);
  }

  const meilleurVendeur = [...parVendeur.values()].sort((a, b) => b.ca - a.ca)[0] ?? null;
  const meilleurProduitEntree = [...parProduit.entries()].sort(
    // À nombre de ventes égal, le chiffre d'affaires départage.
    (a, b) => b[1].nbVentes - a[1].nbVentes || b[1].ca - a[1].ca
  )[0];

  /* Le bénéfice ne porte que sur les ventes chiffrées, et son taux se mesure
     sur la même assiette. Le rapporter au chiffre d'affaires total diluerait
     une marge réelle dans des commandes dont le coût n'est pas encore connu. */
  const beneficeTotal = caEvalue - coutTotal;

  res.json({
    aDesVentes: true,
    nbVentes,
    chiffreAffaires: Math.round(chiffreAffaires),
    meilleurVendeur: meilleurVendeur && {
      nom: meilleurVendeur.nom,
      ca: Math.round(meilleurVendeur.ca),
      nbVentes: meilleurVendeur.nbVentes,
      partPct: chiffreAffaires > 0 ? Math.round((meilleurVendeur.ca / chiffreAffaires) * 100) : 0,
    },
    meilleurProduit: meilleurProduitEntree && {
      nom: meilleurProduitEntree[0],
      nbVentes: meilleurProduitEntree[1].nbVentes,
      ca: Math.round(meilleurProduitEntree[1].ca),
      partPct: Math.round((meilleurProduitEntree[1].nbVentes / nbVentes) * 100),
    },
    /* Bénéfice moyen PAR VENTE : c'est ce qu'on peut comparer d'une période à
       l'autre. Le taux de marge l'accompagne, parce qu'un bénéfice moyen seul
       ne dit pas s'il vient de gros volumes ou de bonnes marges. */
    /* Sur les ventes chiffrées, et sur elles seules. Diviser par toutes les
       ventes ferait baisser le bénéfice moyen à chaque commande en attente. */
    beneficeMoyen: nbVentes - ventesSansCout > 0 ? Math.round(beneficeTotal / (nbVentes - ventesSansCout)) : 0,
    beneficeTotal: Math.round(beneficeTotal),
    margeMoyennePct: caEvalue > 0 ? Math.round((beneficeTotal / caEvalue) * 100) : null,
    /* Commandes en attente de leur prix d'achat. Le dire ici évite qu'un
       directeur lise une marge partielle comme une marge complète. */
    ventesSansCout,
    nbClientsFactures: clientsFactures.size,

    /* Mois en cours compare au mois precedent. Seuls trois indicateurs s'y
       pretent : un « meilleur vendeur » ou un « meilleur produit » sont des
       noms, leur variation n'aurait aucun sens. */
    variations: {
      chiffreAffaires: variation(moisCourant.ca, moisPrecedent.ca),
      nbVentes: variation(moisCourant.nbVentes, moisPrecedent.nbVentes),
      beneficeMoyen: variation(
        moisCourant.nbVentes > 0 ? moisCourant.benefice / moisCourant.nbVentes : 0,
        moisPrecedent.nbVentes > 0 ? moisPrecedent.benefice / moisPrecedent.nbVentes : 0
      ),
    },
  });
});

/** Ce qui remplace un pays, un secteur ou un vendeur absent. */
const NON_RENSEIGNE = "Non renseigné";

/** Combien de barres avant de replier la traîne. */
const MAX_LIGNES = 8;

type Cumul = { montant: number; nbVentes: number };

/** Replie tout ce qui dépasse en une ligne « Autres », valeurs comprises. */
function replier<T extends { label: string }>(lignes: T[], garder: number, libelleReste: string, sommer: (t: T) => number) {
  if (lignes.length <= garder) return lignes;
  const tete = lignes.slice(0, garder);
  const reste = lignes.slice(garder).reduce((s, l) => s + sommer(l), 0);
  return reste > 0 ? [...tete, { label: libelleReste, montant: reste, nbVentes: 0 } as unknown as T] : tete;
}

/**
 * Analyses du tableau de bord de direction.
 *
 * Les quatre ventilations du chiffre d'affaires et les trois regroupements de
 * produits sont calculés d'un seul tenant et renvoyés ensemble. Changer de
 * filtre à l'écran est alors immédiat, sans aller-retour réseau ni attente :
 * la table des ventes est petite, la recalculer intégralement coûte moins
 * cher qu'une requête par dimension.
 */
directionRouter.get("/analyses", async (req, res) => {
  const ventes = await prisma.vente.findMany({
    where: (await perimetreVentes(req.utilisateur!)) ?? undefined,
    select: {
      produit: true,
      quantite: true,
      prixAchat: true,
      prixVente: true,
      vendeurNom: true,
      clientNom: true,
      dateVente: true,
      client: { select: { pays: true, secteurActivite: true } },
    },
    orderBy: { dateVente: "desc" },
  });

  /** Clés de regroupement d'une vente, une par dimension proposée à l'écran. */
  const dimensions = (v: (typeof ventes)[number]) => ({
    pays: v.client?.pays || NON_RENSEIGNE,
    secteur: v.client?.secteurActivite || NON_RENSEIGNE,
    commercial: v.vendeurNom || NON_RENSEIGNE,
    produit: v.produit,
  });

  // -------------------------------------------------- Chiffre d'affaires
  const ca: Record<string, Map<string, Cumul>> = {
    pays: new Map(),
    secteur: new Map(),
    commercial: new Map(),
    produit: new Map(),
  };

  // ------------------- Ventes par produit, à l'intérieur de chaque groupe
  const parGroupe: Record<string, Map<string, Map<string, Cumul>>> = {
    commercial: new Map(),
    pays: new Map(),
    secteur: new Map(),
  };

  for (const v of ventes) {
    const montant = nb(v.prixVente) * v.quantite;
    const cles = dimensions(v);

    for (const dim of Object.keys(ca)) {
      const cle = cles[dim as keyof typeof cles];
      const acc = ca[dim].get(cle) ?? { montant: 0, nbVentes: 0 };
      acc.montant += montant;
      acc.nbVentes += 1;
      ca[dim].set(cle, acc);
    }

    for (const dim of Object.keys(parGroupe)) {
      const cle = cles[dim as keyof typeof cles];
      const produits = parGroupe[dim].get(cle) ?? new Map<string, Cumul>();
      const acc = produits.get(v.produit) ?? { montant: 0, nbVentes: 0 };
      acc.montant += montant;
      // « Le plus vendu » se compte en ventes, pas en quantités : dix
      // licences en une fois restent une vente.
      acc.nbVentes += 1;
      produits.set(v.produit, acc);
      parGroupe[dim].set(cle, produits);
    }
  }

  const classement = (m: Map<string, Cumul>) =>
    [...m.entries()]
      .map(([label, c]) => ({ label, montant: Math.round(c.montant), nbVentes: c.nbVentes }))
      .sort((a, b) => b.montant - a.montant);

  const chiffreAffaires = Object.fromEntries(
    Object.entries(ca).map(([dim, m]) => [
      dim,
      replier(classement(m), MAX_LIGNES, "Autres", (l) => l.montant),
    ])
  );

  /* Pour chaque groupe, le produit qui y revient le plus souvent. À nombre de
     ventes égal, le chiffre d'affaires départage : deux produits ex aequo en
     volume ne pèsent pas la même chose. */
  const meilleursProduits = Object.fromEntries(
    Object.entries(parGroupe).map(([dim, groupes]) => [
      dim,
      [...groupes.entries()]
        .map(([groupe, produits]) => {
          const [produit, c] = [...produits.entries()].sort(
            (a, b) => b[1].nbVentes - a[1].nbVentes || b[1].montant - a[1].montant
          )[0];
          const totalGroupe = [...produits.values()].reduce((s, p) => s + p.nbVentes, 0);
          return {
            groupe,
            produit,
            nbVentes: c.nbVentes,
            montant: Math.round(c.montant),
            // Part du produit dominant dans les ventes du groupe : dit si le
            // « meilleur » écrase les autres ou s'il gagne de justesse.
            partPct: totalGroupe > 0 ? Math.round((c.nbVentes / totalGroupe) * 100) : 0,
          };
        })
        .sort((a, b) => b.nbVentes - a.nbVentes || b.montant - a.montant)
        .slice(0, MAX_LIGNES),
    ])
  );

  /* Ordre global des produits, tous filtres confondus.
     C'est lui qui fixe la couleur de chaque produit à l'écran. Sans cet ordre
     stable, la teinte suivrait le rang dans la vue courante : changer de
     filtre repeindrait les produits, et un même produit changerait de couleur
     d'une vue à l'autre. La couleur doit suivre l'entité, jamais son rang. */
  const ordreProduits = classement(ca.produit).map((l) => l.label);

  /* Evolution des douze derniers mois, mois vides compris : un trou dans une
     serie temporelle est une information, le masquer donnerait une courbe
     faussement reguliere. */
  const maintenant = new Date();
  const parMois: { mois: string; ca: number; benefice: number; nbVentes: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(maintenant.getFullYear(), maintenant.getMonth() - i, 1);
    parMois.push({
      mois: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      ca: 0,
      benefice: 0,
      nbVentes: 0,
    });
  }
  const indexMois = new Map(parMois.map((m, i) => [m.mois, i]));
  for (const v of ventes) {
    const cle = `${v.dateVente.getFullYear()}-${String(v.dateVente.getMonth() + 1).padStart(2, "0")}`;
    const i = indexMois.get(cle);
    if (i === undefined) continue;
    const montant = montantDe(v);
    const marge = margeDe(v);
    parMois[i].ca += montant;
    if (marge !== null) parMois[i].benefice += marge;
    parMois[i].nbVentes += 1;
  }

  res.json({
    chiffreAffaires,
    meilleursProduits,
    ordreProduits,
    parMois: parMois.map((m) => ({ ...m, ca: Math.round(m.ca), benefice: Math.round(m.benefice) })),
    dernieresVentes: ventes.slice(0, 8).map((v) => ({
      dateVente: v.dateVente,
      clientNom: v.clientNom,
      produit: v.produit,
      vendeurNom: v.vendeurNom,
      quantite: v.quantite,
      montant: Math.round(montantDe(v)),
      benefice: margeDe(v) === null ? null : Math.round(margeDe(v)!),
    })),
  });
});


/* ==========================================================================
   Équipes
   ========================================================================== */

/**
 * Agrégats de vente par vendeur.
 *
 * groupBy ne sait pas multiplier deux colonnes ; le chiffre d'affaires se
 * recompose donc ligne à ligne. La table des ventes reste petite et cette
 * lecture sert plusieurs vues, autant la factoriser.
 */
async function agregatsParVendeur(perimetre: Prisma.VenteWhereInput | null = null) {
  const lignes = await prisma.vente.findMany({
    where: perimetre ?? undefined,
    select: {
      vendeurId: true,
      nature: true,
      prixVente: true,
      prixAchat: true,
      quantite: true,
      dateVente: true,
    },
  });

  /* L'assiette des commissions est ventilée par nature en plus d'être
     cumulée : depuis que le taux dépend de ce qui est vendu, un total global
     ne permet plus de retrouver une commission. */
  type Agregat = {
    ca: number;
    /** Chiffre d'affaires des seules ventes chiffrées : assiette du taux de marge. */
    caEvalue: number;
    benefice: number;
    caParNature: AssietteParNature;
    nbVentes: number;
    derniereVente: Date | null;
  };

  const par = new Map<string, Agregat>();
  for (const l of lignes) {
    if (!l.vendeurId) continue;
    const acc: Agregat = par.get(l.vendeurId) ?? {
      ca: 0,
      caEvalue: 0,
      benefice: 0,
      caParNature: assietteVide(),
      nbVentes: 0,
      derniereVente: null,
    };
    const marge = margeDe(l);
    const montant = montantDe(l);
    acc.ca += montant;
    /* Hors du test sur la marge : la commission porte sur le chiffre
       d'affaires et n'attend plus le prix d'achat. */
    acc.caParNature[l.nature] += montant;
    if (marge !== null) {
      acc.caEvalue += montant;
      acc.benefice += marge;
    }
    acc.nbVentes += 1;
    if (!acc.derniereVente || l.dateVente > acc.derniereVente) acc.derniereVente = l.dateVente;
    par.set(l.vendeurId, acc);
  }
  return par;
}

/** Rôles qui composent chaque équipe affichée au directeur général. */
const ROLES_COMMERCIALE = ["RESPONSABLE_COMMERCIAL", "COMMERCIAL"] as const;
const ROLES_PROJET = ["CHEF_DE_PROJET"] as const;

/**
 * Page « Nos équipes » : un encart par équipe, sans le détail.
 *
 * On ne renvoie que ce que les encarts affichent. Le détail d'une équipe a sa
 * propre route : charger toutes les ventes de tout le monde pour dessiner deux
 * vignettes serait du gaspillage.
 */
directionRouter.get("/equipes", async (req, res) => {
  /* Pour un responsable commercial, « l'équipe commerciale » est la sienne.
     La vignette de l'équipe projet reste celle de l'entreprise : il ne
     l'encadre pas, mais savoir qui chiffre ses dossiers lui sert. */
  const perimetre = await perimetreVentes(req.utilisateur!);
  const vendeurs = await perimetreVendeurs(req.utilisateur!);

  const [commerciaux, chefsProjet, agregats, projetsTousChefs] = await Promise.all([
    prisma.utilisateur.findMany({
      where: avec({ role: { in: [...ROLES_COMMERCIALE] } }, vendeurs),
      select: { id: true, actif: true, pays: true },
    }),
    prisma.utilisateur.findMany({
      where: { role: { in: [...ROLES_PROJET] } },
      select: { id: true, actif: true, pays: true },
    }),
    agregatsParVendeur(perimetre),
    prisma.projet.findMany({ select: SELECT_BILAN }),
  ]);

  const cumul = commerciaux.reduce(
    (acc, c) => {
      const a = agregats.get(c.id);
      if (a) {
        acc.ca += a.ca;
        acc.benefice += a.benefice;
        acc.nbVentes += a.nbVentes;
      }
      return acc;
    },
    { ca: 0, benefice: 0, nbVentes: 0 }
  );

  res.json({
    commerciale: {
      effectif: commerciaux.length,
      effectifActif: commerciaux.filter((c) => c.actif).length,
      // Pays distincts couverts, ce que l'encart annonce comme portée.
      nbPays: new Set(commerciaux.map((c) => c.pays).filter(Boolean)).size,
      chiffreAffaires: Math.round(cumul.ca),
      benefice: Math.round(cumul.benefice),
      nbVentes: cumul.nbVentes,
    },
    projet: {
      effectif: chefsProjet.length,
      effectifActif: chefsProjet.filter((c) => c.actif).length,
      nbPays: new Set(chefsProjet.map((c) => c.pays).filter(Boolean)).size,
      ...bilanProjets(projetsTousChefs),
    },
  });
});

/**
 * Liste de l'équipe commerciale.
 *
 * La recherche et le filtre pays sont appliqués en base plutôt qu'à l'écran :
 * la liste a vocation à grandir, et filtrer côté navigateur obligerait à tout
 * télécharger. « mode: insensitive » parce qu'on cherche un nom, pas une
 * chaîne exacte.
 */
directionRouter.get("/equipe-commerciale", async (req, res) => {
  const recherche = String(req.query.recherche ?? "").trim();
  const pays = String(req.query.pays ?? "").trim();

  const filtres: Record<string, unknown> = { role: { in: [...ROLES_COMMERCIALE] } };
  if (pays) filtres.pays = pays;
  if (recherche) {
    filtres.OR = [
      { nomComplet: { contains: recherche, mode: "insensitive" } },
      { email: { contains: recherche, mode: "insensitive" } },
      { identifiant: { contains: recherche, mode: "insensitive" } },
    ];
  }

  /* Le responsable commercial ne liste que les siens, et les facettes du
     filtre suivent : lui proposer un pays où il n'a personne donnerait une
     liste vide sans qu'il comprenne pourquoi. */
  const perimetre = await perimetreVentes(req.utilisateur!);
  const vendeurs = await perimetreVendeurs(req.utilisateur!);

  const [membres, tousPays, agregats] = await Promise.all([
    prisma.utilisateur.findMany({
      where: avec(filtres as Prisma.UtilisateurWhereInput, vendeurs),
      select: {
        id: true,
        nomComplet: true,
        identifiant: true,
        email: true,
        fonction: true,
        role: true,
        actif: true,
        pays: true,
        tauxCommissionPct: true,
      },
    }),
    /* Facette du filtre : calculée sur toute l'équipe et non sur le résultat
       courant, sinon choisir un pays effacerait les autres choix de la liste
       et on ne pourrait plus en changer. */
    prisma.utilisateur.findMany({
      where: avec(
        { role: { in: [...ROLES_COMMERCIALE] }, pays: { not: null } },
        vendeurs
      ),
      select: { pays: true },
      distinct: ["pays"],
      orderBy: { pays: "asc" },
    }),
    agregatsParVendeur(perimetre),
  ]);

  const lignes = membres
    .map((m) => {
      const a = agregats.get(m.id);
      const benefice = Math.round(a?.benefice ?? 0);
      return {
        id: m.id,
        nomComplet: m.nomComplet,
        identifiant: m.identifiant,
        email: m.email,
        fonction: m.fonction,
        role: m.role,
        actif: m.actif,
        pays: m.pays,
        chiffreAffaires: Math.round(a?.ca ?? 0),
        benefice,
        nbVentes: a?.nbVentes ?? 0,
        derniereVente: a?.derniereVente ?? null,
        commission: commissionCumulee(a?.caParNature ?? assietteVide(), m.tauxCommissionPct),
      };
    })
    /* Du plus gros contributeur au plus petit : c'est le classement que
       cherche un directeur général, pas l'ordre alphabétique. */
    .sort((a, b) => b.chiffreAffaires - a.chiffreAffaires || a.nomComplet.localeCompare(b.nomComplet));

  res.json({ membres: lignes, pays: tousPays.map((p) => p.pays as string) });
});

/* ==========================================================================
   Prix d'achat des commandes
   ========================================================================== */

/**
 * Commandes en attente de leur prix d'achat.
 *
 * Le commercial enregistre ce que le client a validé dans Zoho : il connaît
 * le prix de vente, jamais le coût. Tant que celui-ci manque, la vente compte
 * dans le chiffre d'affaires mais reste hors marge, hors classement à la
 * rentabilité et hors commission.
 *
 * Cette file est donc la contrepartie directe de ce choix : sans elle, les
 * commandes non chiffrées s'accumuleraient sans que personne ne le sache, et
 * les commerciaux attendraient une commission que rien ne déclenche.
 */
directionRouter.get("/ventes/sans-cout", requirePermission("ventes.cout"), async (_req, res) => {
  const lignes = await prisma.vente.findMany({
    where: { prixAchat: null },
    /* De la plus ancienne à la plus récente : c'est celle qui attend depuis le
       plus longtemps qui bloque une commission. */
    orderBy: [{ dateVente: "asc" }, { createdAt: "asc" }],
    take: 300,
    select: {
      id: true,
      dateVente: true,
      referenceCommande: true,
      clientNom: true,
      vendeurNom: true,
      produit: true,
      nature: true,
      quantite: true,
      prixVente: true,
    },
  });

  const total = await prisma.vente.count({ where: { prixAchat: null } });

  res.json({
    total,
    /* Ce que ces lignes pèsent : une file de deux cents lignes à cent mille
       francs ne demande pas la même attention qu'une seule à trente millions. */
    caEnAttente: Math.round(lignes.reduce((t, l) => t + nb(l.prixVente) * l.quantite, 0)),
    lignes: lignes.map((l) => ({
      ...l,
      prixVente: Math.round(nb(l.prixVente)),
      montant: Math.round(nb(l.prixVente) * l.quantite),
    })),
  });
});

/**
 * Renseigne, corrige ou retire le prix d'achat d'une ligne.
 *
 * Le coût décide de la commission de quelqu'un d'autre : on garde donc qui l'a
 * saisi et quand, pour que la question se règle sans aller lire un journal.
 *
 * Null est accepté et remet la ligne en attente. C'est utile quand un coût a
 * été saisi par erreur : le retirer vaut mieux que de laisser une marge fausse
 * alimenter une commission.
 */
directionRouter.patch("/ventes/:id/cout", requirePermission("ventes.cout"), async (req, res) => {
  const moi = req.utilisateur!;
  const vente = await prisma.vente.findUnique({
    where: { id: req.params.id },
    select: { id: true, prixVente: true, quantite: true, nature: true, commissionVerseeLe: true },
  });
  if (!vente) return res.status(404).json({ error: "Vente introuvable." });

  /* Une commission déjà versée a quitté l'outil : changer le coût maintenant
     recalculerait un montant qui ne correspondrait plus à ce qui a été payé. */
  if (vente.commissionVerseeLe) {
    return res.status(409).json({
      error: "La commission de cette vente a déjà été versée : son coût ne peut plus être modifié.",
    });
  }

  const brut = (req.body as { prixAchat?: number | null }).prixAchat;
  if (brut === null) {
    const remise = await prisma.vente.update({
      where: { id: vente.id },
      data: { prixAchat: null, coutSaisiParNom: null, coutSaisiLe: null },
      select: { id: true },
    });
    return res.json({ id: remise.id, prixAchat: null, benefice: null });
  }

  const prixAchat = Number(brut);
  if (!Number.isFinite(prixAchat) || prixAchat < 0) {
    return res.status(400).json({ error: "Le prix d'achat est invalide." });
  }

  const maj = await prisma.vente.update({
    where: { id: vente.id },
    data: {
      prixAchat: Math.round(prixAchat),
      coutSaisiParNom: moi.nomComplet,
      coutSaisiLe: new Date(),
    },
    select: { id: true, prixAchat: true, prixVente: true, quantite: true },
  });

  const benefice = Math.round((nb(maj.prixVente) - nb(maj.prixAchat)) * maj.quantite);
  res.json({ id: maj.id, prixAchat: Math.round(nb(maj.prixAchat)), benefice });
});

/** Fiche d'un commercial : ce qu'il a réalisé, et le détail de ses ventes. */
directionRouter.get("/commercial/:id", async (req, res) => {
  /* Hors de son équipe, la fiche est introuvable et non refusée : confirmer
     l'existence d'un collègue qu'on n'encadre pas n'apporte rien. */
  const membre = await prisma.utilisateur.findFirst({
    where: avec(
      { id: req.params.id, role: { in: [...ROLES_COMMERCIALE] } },
      await perimetreVendeurs(req.utilisateur!)
    ),
    select: {
      id: true,
      nomComplet: true,
      identifiant: true,
      email: true,
      fonction: true,
      role: true,
      actif: true,
      pays: true,
      dernierAcces: true,
      tauxCommissionPct: true,
      responsable: { select: { id: true, nomComplet: true } },
    },
  });

  /* 404 et non 403 : on ne révèle pas qu'un identifiant existe mais désigne
     quelqu'un d'autre qu'un commercial. Cohérent avec les fiches clients. */
  if (!membre) return res.status(404).json({ error: "Commercial introuvable." });

  const ventes = await prisma.vente.findMany({
    where: { vendeurId: membre.id },
    orderBy: { dateVente: "desc" },
    select: {
      id: true,
      dateVente: true,
      clientNom: true,
      produit: true,
      nature: true,
      quantite: true,
      prixAchat: true,
      prixVente: true,
      referenceCommande: true,
      commissionVerseeLe: true,
    },
  });

  let ca = 0;
  let benefice = 0;
  let caEvalue = 0;
  const caParNature = assietteVide();
  const clients = new Set<string>();
  const maintenant = new Date();
  const parMois: { mois: string; ca: number; benefice: number; nbVentes: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(maintenant.getFullYear(), maintenant.getMonth() - i, 1);
    parMois.push({
      mois: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      ca: 0,
      benefice: 0,
      nbVentes: 0,
    });
  }
  const indexMois = new Map(parMois.map((m, i) => [m.mois, i]));

  const detail = ventes.map((v) => {
    const montant = montantDe(v);
    const marge = margeDe(v);
    ca += montant;
    caParNature[v.nature] += montant;
    if (marge !== null) {
      caEvalue += montant;
      benefice += marge;
    }
    clients.add(v.clientNom);

    const cle = `${v.dateVente.getFullYear()}-${String(v.dateVente.getMonth() + 1).padStart(2, "0")}`;
    const i = indexMois.get(cle);
    if (i !== undefined) {
      parMois[i].ca += montant;
      if (marge !== null) parMois[i].benefice += marge;
      parMois[i].nbVentes += 1;
    }

    return {
      id: v.id,
      dateVente: v.dateVente,
      clientNom: v.clientNom,
      produit: v.produit,
      quantite: v.quantite,
      montant: Math.round(montant),
      benefice: marge === null ? null : Math.round(marge),
      /* Ce qu'il faut pour rouvrir la ligne en correction : la nature fixe le
         taux, le prix unitaire est ce qui se saisit, et la référence identifie
         le document d'origine. Sans eux, le formulaire d'édition s'ouvrirait
         vide et ferait ressaisir ce qui est déjà juste. */
      nature: v.nature,
      prixVente: Number(v.prixVente),
      referenceCommande: v.referenceCommande,
      /* Commission ligne à ligne : c'est ainsi qu'elle se vérifie. Un total
         seul ne se conteste pas, et une commission se conteste. Jamais nulle
         désormais : son assiette est le montant vendu, connu dès la saisie. */
      commission: commissionDe(montant, v.nature, membre.tauxCommissionPct),
      /* Le versement voyage avec le montant : les deux écrans lisent le même
         type, et une fiche qui annoncerait une commission sans dire si elle a
         été réglée poserait au directeur la question qu'il vient résoudre. */
      commissionVerseeLe: v.commissionVerseeLe,
    };
  });

  // Position du commercial dans le chiffre d'affaires de toute l'équipe.
  const agregats = await agregatsParVendeur();
  const equipe = await prisma.utilisateur.findMany({
    where: { role: { in: [...ROLES_COMMERCIALE] } },
    select: { id: true },
  });
  const caEquipe = equipe.reduce((s, e) => s + (agregats.get(e.id)?.ca ?? 0), 0);
  const classement = equipe
    .map((e) => ({ id: e.id, ca: agregats.get(e.id)?.ca ?? 0 }))
    .sort((a, b) => b.ca - a.ca);

  res.json({
    membre: {
      id: membre.id,
      nomComplet: membre.nomComplet,
      identifiant: membre.identifiant,
      email: membre.email,
      fonction: membre.fonction,
      role: membre.role,
      actif: membre.actif,
      pays: membre.pays,
      dernierAcces: membre.dernierAcces,
      responsable: membre.responsable,
      /* Le barème part avec la fiche : un taux unique n'existe plus, et le
         directeur a besoin de la grille pour relire une commission. */
      bareme: BAREME_PCT,
      tauxNegociePct:
        membre.tauxCommissionPct === null || membre.tauxCommissionPct === undefined
          ? null
          : Number(membre.tauxCommissionPct),
    },
    chiffreAffaires: Math.round(ca),
    benefice: Math.round(benefice),
    commissions: commissionCumulee(caParNature, membre.tauxCommissionPct),
    margePct: caEvalue > 0 ? Math.round((benefice / caEvalue) * 100) : null,
    nbVentes: ventes.length,
    /* Ce qui attend encore son prix d'achat : un taux de marge calculé sur la
       moitié des ventes ne se lit pas comme un taux calculé sur toutes. */
    ventesSansCout: ventes.filter((v) => v.prixAchat === null).length,
    nbClients: clients.size,
    partEquipePct: caEquipe > 0 ? Math.round((ca / caEquipe) * 100) : 0,
    rang: classement.findIndex((c) => c.id === membre.id) + 1,
    effectifEquipe: equipe.length,
    derniereVente: ventes[0]?.dateVente ?? null,
    parMois: parMois.map((m) => ({ ...m, ca: Math.round(m.ca), benefice: Math.round(m.benefice) })),
    ventes: detail,
  });
});


/* ==========================================================================
   Équipe projet
   ========================================================================== */

/** Projets encore ouverts : ni livrés, ni annulés. */
const STATUTS_OUVERTS = ["EN_PREPARATION", "EN_COURS", "EN_PAUSE"] as const;

type BilanProjets = {
  total: number;
  ouverts: number;
  livres: number;
  enRetard: number;
  annules: number;
  budgetPilote: number;
  budgetOuvert: number;
  /** Livrés au plus tard à la date promise, sur l'ensemble des livrés. */
  respectDelaisPct: number | null;
  avancementMoyenPct: number | null;
  derniereLivraison: Date | null;
};

type LigneProjet = {
  statut: string;
  budget: unknown;
  avancementPct: number;
  dateFinPrevue: Date;
  dateFinReelle: Date | null;
};

/**
 * Agrège un lot de projets.
 *
 * « En retard » se mesure sur la promesse tenue, pas sur un ressenti : un
 * projet encore ouvert dont l'échéance est passée est en retard, et un projet
 * livré après sa date promise compte comme un manquement au délai, même s'il
 * est aujourd'hui clos.
 */
function bilanProjets(projets: LigneProjet[], maintenant = new Date()): BilanProjets {
  let ouverts = 0;
  let livres = 0;
  let annules = 0;
  let enRetard = 0;
  let budgetPilote = 0;
  let budgetOuvert = 0;
  let livresDansLesDelais = 0;
  let sommeAvancement = 0;
  let derniereLivraison: Date | null = null;

  for (const p of projets) {
    const montant = nb(p.budget);
    const estOuvert = (STATUTS_OUVERTS as readonly string[]).includes(p.statut);

    // Un projet annulé n'a rien piloté : l'inclure gonflerait le budget.
    if (p.statut !== "ANNULE") budgetPilote += montant;

    if (estOuvert) {
      ouverts += 1;
      budgetOuvert += montant;
      sommeAvancement += p.avancementPct;
      if (p.dateFinPrevue < maintenant) enRetard += 1;
    } else if (p.statut === "LIVRE") {
      livres += 1;
      if (p.dateFinReelle && p.dateFinReelle <= p.dateFinPrevue) livresDansLesDelais += 1;
      if (p.dateFinReelle && (!derniereLivraison || p.dateFinReelle > derniereLivraison)) {
        derniereLivraison = p.dateFinReelle;
      }
    } else {
      annules += 1;
    }
  }

  return {
    total: projets.length,
    ouverts,
    livres,
    enRetard,
    annules,
    budgetPilote: Math.round(budgetPilote),
    budgetOuvert: Math.round(budgetOuvert),
    // Null et non zéro tant que rien n'est livré : on ne peut pas juger d'un
    // respect des délais sans livraison.
    respectDelaisPct: livres > 0 ? Math.round((livresDansLesDelais / livres) * 100) : null,
    avancementMoyenPct: ouverts > 0 ? Math.round(sommeAvancement / ouverts) : null,
    derniereLivraison,
  };
}

const SELECT_BILAN = {
  statut: true,
  budget: true,
  avancementPct: true,
  dateFinPrevue: true,
  dateFinReelle: true,
} as const;

/**
 * Liste de l'équipe projet, même contrat que l'équipe commerciale : recherche
 * et filtre pays appliqués en base, facette calculée sur tout l'effectif.
 */
directionRouter.get("/equipe-projet", async (req, res) => {
  const recherche = String(req.query.recherche ?? "").trim();
  const pays = String(req.query.pays ?? "").trim();

  const filtres: Record<string, unknown> = { role: { in: [...ROLES_PROJET] } };
  if (pays) filtres.pays = pays;
  if (recherche) {
    filtres.OR = [
      { nomComplet: { contains: recherche, mode: "insensitive" } },
      { email: { contains: recherche, mode: "insensitive" } },
      { identifiant: { contains: recherche, mode: "insensitive" } },
    ];
  }

  const [membres, tousPays, projets] = await Promise.all([
    prisma.utilisateur.findMany({
      where: filtres,
      select: {
        id: true,
        nomComplet: true,
        identifiant: true,
        email: true,
        fonction: true,
        role: true,
        actif: true,
        pays: true,
      },
    }),
    prisma.utilisateur.findMany({
      where: { role: { in: [...ROLES_PROJET] }, pays: { not: null } },
      select: { pays: true },
      distinct: ["pays"],
      orderBy: { pays: "asc" },
    }),
    prisma.projet.findMany({ select: { ...SELECT_BILAN, chefDeProjetId: true } }),
  ]);

  const parChef = new Map<string, LigneProjet[]>();
  for (const p of projets) {
    if (!p.chefDeProjetId) continue;
    const lot = parChef.get(p.chefDeProjetId) ?? [];
    lot.push(p);
    parChef.set(p.chefDeProjetId, lot);
  }

  const lignes = membres
    .map((m) => ({ ...m, ...bilanProjets(parChef.get(m.id) ?? []) }))
    /* Classés par charge en cours : c'est la question d'un directeur général,
       qui porte quoi en ce moment, pas qui a le plus livré depuis toujours. */
    .sort((a, b) => b.ouverts - a.ouverts || b.budgetOuvert - a.budgetOuvert || a.nomComplet.localeCompare(b.nomComplet));

  res.json({ membres: lignes, pays: tousPays.map((p) => p.pays as string) });
});

/** Fiche d'un chef de projet : son bilan, puis chacun de ses projets. */
directionRouter.get("/chef-projet/:id", async (req, res) => {
  const membre = await prisma.utilisateur.findFirst({
    where: { id: req.params.id, role: { in: [...ROLES_PROJET] } },
    select: {
      id: true,
      nomComplet: true,
      identifiant: true,
      email: true,
      fonction: true,
      role: true,
      actif: true,
      pays: true,
      dernierAcces: true,
    },
  });
  if (!membre) return res.status(404).json({ error: "Chef de projet introuvable." });

  const projets = await prisma.projet.findMany({
    where: { chefDeProjetId: membre.id },
    orderBy: [{ dateFinPrevue: "desc" }],
    select: {
      id: true,
      nom: true,
      clientNom: true,
      statut: true,
      budget: true,
      avancementPct: true,
      dateDebut: true,
      dateFinPrevue: true,
      dateFinReelle: true,
      vente: { select: { produit: true, vendeurNom: true } },
    },
  });

  const maintenant = new Date();
  const bilan = bilanProjets(projets, maintenant);

  // Position dans l'équipe, sur la charge en cours.
  const equipe = await prisma.utilisateur.findMany({
    where: { role: { in: [...ROLES_PROJET] } },
    select: { id: true },
  });
  const tous = await prisma.projet.findMany({ select: { ...SELECT_BILAN, chefDeProjetId: true } });
  const ouvertsPar = new Map<string, number>();
  for (const p of tous) {
    if (!p.chefDeProjetId) continue;
    if (!(STATUTS_OUVERTS as readonly string[]).includes(p.statut)) continue;
    ouvertsPar.set(p.chefDeProjetId, (ouvertsPar.get(p.chefDeProjetId) ?? 0) + 1);
  }
  const classement = equipe
    .map((e) => ({ id: e.id, ouverts: ouvertsPar.get(e.id) ?? 0 }))
    .sort((a, b) => b.ouverts - a.ouverts);

  res.json({
    membre,
    ...bilan,
    rang: classement.findIndex((c) => c.id === membre.id) + 1,
    effectifEquipe: equipe.length,
    projets: projets.map((p) => ({
      id: p.id,
      nom: p.nom,
      clientNom: p.clientNom,
      statut: p.statut,
      budget: Math.round(nb(p.budget)),
      avancementPct: p.avancementPct,
      dateDebut: p.dateDebut,
      dateFinPrevue: p.dateFinPrevue,
      dateFinReelle: p.dateFinReelle,
      produit: p.vente?.produit ?? null,
      vendeurNom: p.vente?.vendeurNom ?? null,
      /* Calculé ici et non à l'écran : le retard dépend de l'heure du serveur,
         pas de celle du poste qui consulte. */
      enRetard:
        (STATUTS_OUVERTS as readonly string[]).includes(p.statut) && p.dateFinPrevue < maintenant,
      joursDeDerive:
        p.statut === "LIVRE" && p.dateFinReelle
          ? Math.round((p.dateFinReelle.getTime() - p.dateFinPrevue.getTime()) / 86400000)
          : null,
    })),
  });
});


/* ==========================================================================
   Partenaires
   ========================================================================== */

/**
 * Partenaires technologiques, avec le volume réalisé sous chaque programme.
 *
 * Un palier se gagne au volume : rattacher chaque partenaire aux ventes de ses
 * produits rend la condition de chiffre d'affaires mesurable au lieu de la
 * laisser déclarative. Le rattachement passe par des mots-clés, faute de
 * catalogue produit modélisé ; c'est approximatif et assumé, mais cela vaut
 * mieux qu'un champ saisi à la main qui se périmerait en silence.
 */
directionRouter.get("/partenaires", async (req, res) => {
  /* Les partenaires sont ceux de l'entreprise, mais le volume qu'on leur
     attribue suit le périmètre du lecteur : un responsable commercial dont le
     tableau de bord annonce cinquante millions ne doit pas lire deux cents
     millions sur cette page. */
  const [partenaires, ventes] = await Promise.all([
    prisma.partenaire.findMany({
      orderBy: { nom: "asc" },
      include: { conditions: { orderBy: { ordre: "asc" } } },
    }),
    prisma.vente.findMany({
      where: (await perimetreVentes(req.utilisateur!)) ?? undefined,
      select: { produit: true, prixVente: true, prixAchat: true, quantite: true, dateVente: true },
    }),
  ]);

  // Douze mois glissants : les programmes partenaires raisonnent sur l'année
  // écoulée, pas sur l'histoire complète.
  const debutFenetre = new Date();
  debutFenetre.setFullYear(debutFenetre.getFullYear() - 1);

  const lignes = partenaires.map((p) => {
    const cles = p.motsClesProduits.map((m) => m.toLowerCase());
    const concerne = (produit: string) => {
      const bas = produit.toLowerCase();
      return cles.some((c) => bas.includes(c));
    };

    let caTotal = 0;
    let caDouzeMois = 0;
    let beneficeDouzeMois = 0;
    let nbVentes = 0;
    const produits = new Set<string>();

    for (const v of ventes) {
      if (!concerne(v.produit)) continue;
      const montant = nb(v.prixVente) * v.quantite;
      caTotal += montant;
      produits.add(v.produit);
      if (v.dateVente >= debutFenetre) {
        caDouzeMois += montant;
        {
          const marge = margeDe(v);
          if (marge !== null) beneficeDouzeMois += marge;
        }
        nbVentes += 1;
      }
    }

    const rang = p.paliers.indexOf(p.niveauActuel);
    const niveauSuivant = rang >= 0 && rang < p.paliers.length - 1 ? p.paliers[rang + 1] : null;

    /* Une condition portant un seuil est tranchée par les ventes, pas par une
       case cochée : c'est le seul moyen que son verdict ne contredise pas le
       chiffre d'affaires affiché au-dessus. */
    const conditions = p.conditions.map((c) => {
      const seuil = c.seuilCaXAF === null ? null : nb(c.seuilCaXAF);
      const mesuree = seuil !== null && seuil > 0;
      return {
        id: c.id,
        libelle: c.libelle,
        exigence: c.exigence,
        situation: c.situation,
        satisfaite: mesuree ? caDouzeMois >= seuil : c.satisfaite,
        mesuree,
        seuil,
        realise: mesuree ? Math.round(caDouzeMois) : null,
        progressionPct: mesuree ? Math.min(100, Math.round((caDouzeMois / seuil) * 100)) : null,
      };
    });
    const remplies = conditions.filter((c) => c.satisfaite).length;

    return {
      id: p.id,
      nom: p.nom,
      type: p.type,
      siteWeb: p.siteWeb,
      paliers: p.paliers,
      niveauActuel: p.niveauActuel,
      /* -1 quand le niveau courant ne figure pas dans l'échelle : la donnée
         est alors incohérente, et l'interface doit pouvoir le dire plutôt que
         d'afficher une position inventée. */
      rangActuel: rang,
      niveauSuivant,
      auSommet: niveauSuivant === null && rang >= 0,
      depuis: p.depuis,
      channelManager:
        p.channelManagerNom || p.channelManagerEmail || p.channelManagerTelephone
          ? {
              nom: p.channelManagerNom,
              email: p.channelManagerEmail,
              telephone: p.channelManagerTelephone,
            }
          : null,
      notes: p.notes,
      conditions,
      conditionsRemplies: remplies,
      conditionsTotal: conditions.length,
      caDouzeMois: Math.round(caDouzeMois),
      caTotal: Math.round(caTotal),
      beneficeDouzeMois: Math.round(beneficeDouzeMois),
      nbVentesDouzeMois: nbVentes,
      produits: [...produits].sort(),
    };
  });

  res.json({ partenaires: lignes });
});

/* ==========================================================================
   Suivi d'un commercial par son encadrement
   ========================================================================== */

/**
 * Tout ce qu'un responsable veut savoir d'un de ses commerciaux, hors chiffre
 * d'affaires qui vit déjà dans la fiche.
 *
 * Un seul appel pour quatre questions. Quatre routes auraient été plus
 * propres sur le papier, mais la page les affiche ensemble et les demander
 * séparément ferait clignoter l'écran quatre fois.
 *
 * Lecture seule : rien ne se modifie ici. Fixer un objectif passe par
 * « POST /api/planning/objectifs » avec « pourUtilisateurId », qui vérifie
 * lui-même l'appartenance à l'équipe.
 */
directionRouter.get("/commercial/:id/suivi", async (req, res) => {
  const membre = await prisma.utilisateur.findFirst({
    where: avec(
      { id: req.params.id, role: { in: [...ROLES_COMMERCIALE] } },
      await perimetreVendeurs(req.utilisateur!)
    ),
    select: { id: true, nomComplet: true },
  });
  if (!membre) return res.status(404).json({ error: "Commercial introuvable." });

  /* Trois semaines : celle qui vient de s'écouler, la courante, la suivante.
     Un encadrant demande le lundi matin ce qui a été fait la semaine passée
     autant que ce qui est prévu ; et sans borne la requête ramènerait
     l'année entière pour un écran qui n'en montre que quelques lignes. */
  const aujourdhui = new Date();
  const debutSemaine = new Date(aujourdhui);
  debutSemaine.setDate(debutSemaine.getDate() - ((debutSemaine.getDay() + 6) % 7) - 7);
  const finFenetre = new Date(debutSemaine);
  finFenetre.setDate(finFenetre.getDate() + 21);

  const [objectifs, creneaux, cotations, portefeuille] = await Promise.all([
    prisma.objectifCommercial.findMany({
      where: { utilisateurId: membre.id },
      orderBy: [{ debut: "desc" }, { periode: "asc" }],
      take: 12,
      select: {
        id: true,
        titre: true,
        periode: true,
        debut: true,
        cibleCaXAF: true,
        cibleVentes: true,
        cibleRendezVous: true,
        fixeParEncadrement: true,
        definiParNom: true,
      },
    }),
    prisma.saisieTemps.findMany({
      where: {
        utilisateurId: membre.id,
        jour: { gte: jourCalendaire(debutSemaine), lt: jourCalendaire(finFenetre) },
      },
      orderBy: [{ jour: "asc" }, { debutMinutes: "asc" }],
      select: {
        id: true,
        jour: true,
        debutMinutes: true,
        finMinutes: true,
        activite: true,
        clientNom: true,
        statut: true,
      },
    }),
    prisma.demandeCotation.findMany({
      where: { commercialId: membre.id, statut: { not: "CLOTUREE" } },
      orderBy: { echeanceLe: "asc" },
      take: 20,
      select: {
        id: true,
        reference: true,
        objet: true,
        clientNom: true,
        statut: true,
        echeanceLe: true,
        responsableNom: true,
      },
    }),
    prisma.client.findMany({
      where: { proprietaireId: membre.id },
      orderBy: { nom: "asc" },
      take: 200,
      select: { id: true, nom: true, pays: true, secteurActivite: true, chiffreAffaires: true },
    }),
  ]);

  res.json({
    membre,
    objectifs: objectifs.map((o) => ({
      ...o,
      cibleCaXAF: o.cibleCaXAF === null ? null : Math.round(Number(o.cibleCaXAF)),
    })),
    agenda: {
      debut: jourCalendaire(debutSemaine),
      fin: jourCalendaire(finFenetre),
      creneaux,
    },
    cotations: cotations.map((c) => ({
      ...c,
      enRetard: estEnRetard(c.statut, c.echeanceLe),
    })),
    portefeuille: {
      total: portefeuille.length,
      clients: portefeuille.map((c) => ({
        ...c,
        chiffreAffaires: c.chiffreAffaires === null ? null : Math.round(Number(c.chiffreAffaires)),
      })),
    },
  });
});

/* ==========================================================================
   Pilotage de la force de vente
   ========================================================================== */

/**
 * Tableau de bord du responsable commercial.
 *
 * Distinct de celui de la direction, et c'est le point : le directeur général
 * constate, le responsable commercial agit. Ses questions ne sont pas « combien
 * a-t-on vendu » mais « sommes-nous sur la trajectoire que j'ai fixée », « qui
 * décroche » et « quel pays stagne ». L'écran est donc ordonné par ce qu'il
 * doit faire, pas par ce qu'il doit savoir.
 *
 * Son périmètre est la force de vente entière, tous pays du groupe confondus.
 * Voir « perimetreVentes ».
 */
directionRouter.get("/pilotage-commercial", async (req, res) => {
  const maintenant = new Date();
  const anneeEnCours = fenetreDe("ANNEE", maintenant);
  const { debutMois, debutMoisPrecedent } = bornesMensuelles(maintenant);
  const ecoulePct = Math.round(partEcoulee(anneeEnCours) * 100);

  const perimetre = await perimetreVentes(req.utilisateur!);
  const vendeurs = await perimetreVendeurs(req.utilisateur!);

  const [membres, ventes, objectifs, fichesParPays, affaires] = await Promise.all([
    prisma.utilisateur.findMany({
      where: avec({ role: { in: [...ROLES_COMMERCIALE] }, actif: true }, vendeurs),
      select: { id: true, nomComplet: true, pays: true, objectifsPersonnels: true },
    }),
    prisma.vente.findMany({
      where: perimetre ?? undefined,
      select: {
        vendeurId: true,
        produit: true,
        prixVente: true,
        prixAchat: true,
        quantite: true,
        dateVente: true,
        clientId: true,
        clientNom: true,
        /* Le pays vient de la fiche client : la vente ne le porte pas, et
           c'est le marché qu'on veut comparer, pas le bureau du vendeur. */
        client: { select: { pays: true } },
      },
    }),
    /* Les objectifs annuels en cours, des deux sources. Un compte suit soit
       le sien, soit celui de l'encadrement : prendre les deux et trancher
       plus bas évite une requête par commercial. */
    prisma.objectifCommercial.findMany({
      where: {
        periode: "ANNEE",
        debut: new Date(Date.UTC(anneeEnCours.debut.getFullYear(), 0, 1)),
      },
      select: { utilisateurId: true, cibleCaXAF: true, fixeParEncadrement: true },
    }),
    /* Le portefeuille du groupe, par pays. Compté sur les fiches et non sur
       les ventes : un client sans commande cette année reste un client, et
       c'est précisément celui qu'on veut pouvoir retrouver. */
    prisma.client.groupBy({
      by: ["pays"],
      _count: { _all: true },
    }),
    /* Ce qui est engagé mais pas encore vendu. Un objectif qui paraît hors
       d'atteinte ne l'est pas si le pipeline le couvre, et c'est la seule
       mesure qui permet de le savoir avant la fin de l'année. */
    prisma.opportunite.findMany({
      where: { etape: { notIn: ["GAGNEE", "PERDUE"] } },
      select: { commercialId: true, montantEstime: true, etape: true },
    }),
  ]);

  const idsEquipe = new Set(membres.map((m) => m.id));
  const ventesEquipe = ventes.filter((v) => v.vendeurId && idsEquipe.has(v.vendeurId));

  type LigneVente = (typeof ventesEquipe)[number];
  const caDe = (lignes: LigneVente[]) => lignes.reduce((s, v) => s + montantDe(v), 0);

  const ventesAnnee = ventesEquipe.filter((v) => v.dateVente >= anneeEnCours.debut);
  const caAnnee = caDe(ventesAnnee);
  const caMois = caDe(ventesEquipe.filter((v) => v.dateVente >= debutMois));
  const caMoisPrecedent = caDe(
    ventesEquipe.filter((v) => v.dateVente >= debutMoisPrecedent && v.dateVente < debutMois)
  );

  /* La cible du groupe est la somme des cibles individuelles, et non un
     chiffre saisi à part : deux totaux qui se contredisent valent moins
     qu'un seul, et c'est celui-ci que les commerciaux voient sur leur
     propre écran. */
  function cibleDe(m: { id: string; objectifsPersonnels: boolean }): number | null {
    const sourceEncadrement = !m.objectifsPersonnels;
    const o = objectifs.find(
      (x) => x.utilisateurId === m.id && x.fixeParEncadrement === sourceEncadrement
    );
    if (!o || o.cibleCaXAF === null) return null;
    return Math.round(Number(o.cibleCaXAF));
  }

  /* Pondéré par l'étape et non pris au montant plein : un pipeline brut
     promet toujours de quoi couvrir l'objectif, et la probabilité par étape
     est déjà la convention du module. */
  const pipelinePondere = affaires
    .filter((a) => a.commercialId !== null && idsEquipe.has(a.commercialId))
    .reduce((s, a) => s + valeurPonderee(nb(a.montantEstime), a.etape), 0);

  /* Trente jours sans rien enregistrer. Seuil assumé : assez long pour ne pas
     s'alarmer d'un cycle de vente ordinaire, assez court pour qu'un commercial
     en difficulté ne passe pas un trimestre inaperçu. */
  const SILENCE_JOURS = 30;
  const limiteSilence = new Date(maintenant.getTime() - SILENCE_JOURS * 86_400_000);

  const lignes = membres.map((m) => {
    const siennes = ventesAnnee.filter((v) => v.vendeurId === m.id);
    const ca = Math.round(caDe(siennes));
    /* Le bénéfice ne porte que sur les ventes dont le prix d'achat est connu.
       Compter les autres pour zéro les ferait passer pour des ventes sans
       marge, ce qui n'est pas la même chose que des ventes pas encore
       chiffrées : « nbSansCout » dit de combien le classement est incertain. */
    const marges = siennes.map(margeDe);
    const benefice = Math.round(marges.reduce<number>((s, m) => s + (m ?? 0), 0));
    const cible = cibleDe(m);
    const derniereVente = ventesEquipe
      .filter((v) => v.vendeurId === m.id)
      .reduce<Date | null>((d, v) => (d === null || v.dateVente > d ? v.dateVente : d), null);
    return {
      id: m.id,
      nomComplet: m.nomComplet,
      pays: m.pays,
      chiffreAffaires: ca,
      benefice,
      nbSansCout: marges.filter((x) => x === null).length,
      cible,
      /* Null quand aucune cible n'est posée : zéro pour cent se lirait comme
         un échec alors que c'est l'objectif qui manque, et c'est une action
         pour le responsable, pas pour le commercial. */
      atteintePct: cible !== null && cible > 0 ? Math.round((ca / cible) * 100) : null,
      derniereVente,
      nbVentes: siennes.length,
      silencieux: derniereVente === null || derniereVente < limiteSilence,
    };
  });

  /* Par taux d'atteinte croissant, les sans-objectif en tête : cet écran sert
     à repérer ce qui ne va pas, et un classement du meilleur au moins bon
     oblige à le lire à l'envers. */
  lignes.sort((a, b) => {
    if ((a.atteintePct === null) !== (b.atteintePct === null)) {
      return a.atteintePct === null ? -1 : 1;
    }
    return (a.atteintePct ?? 0) - (b.atteintePct ?? 0);
  });

  /* Par pays du client et non du commercial : c'est le marché qui avance ou
     stagne, pas le bureau depuis lequel la vente a été saisie. */
  const parPays = new Map<string, { ca: number; nbVentes: number }>();
  for (const v of ventesAnnee) {
    const cle = v.client?.pays;
    if (!cle) continue;
    const acc = parPays.get(cle) ?? { ca: 0, nbVentes: 0 };
    acc.ca += montantDe(v);
    acc.nbVentes += 1;
    parPays.set(cle, acc);
  }

  const cibleGroupe = lignes.reduce((s, l) => s + (l.cible ?? 0), 0);

  /* Douze mois glissants, mois vides compris : un trou dans une serie
     temporelle est une information, le masquer donnerait une courbe
     faussement reguliere. */
  const parMois: { mois: string; ca: number; nbVentes: number }[] = [];
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(maintenant.getFullYear(), maintenant.getMonth() - i, 1);
    parMois.push({
      mois: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      ca: 0,
      nbVentes: 0,
    });
  }
  const indexMois = new Map(parMois.map((m, i) => [m.mois, i]));
  for (const v of ventesEquipe) {
    const cle = `${v.dateVente.getFullYear()}-${String(v.dateVente.getMonth() + 1).padStart(2, "0")}`;
    const i = indexMois.get(cle);
    if (i === undefined) continue;
    parMois[i].ca += montantDe(v);
    parMois[i].nbVentes += 1;
  }
  for (const m of parMois) m.ca = Math.round(m.ca);

  /* La concentration du chiffre d'affaires, dite « 80/20 ».
     
     Deux chiffres distincts, et les confondre serait une erreur de lecture :
     le nombre de clients qu'il faut cumuler pour atteindre 80 % du chiffre
     mesure la dépendance réelle du groupe, tandis que la part des vingt
     premiers répond à la question telle qu'elle se pose en réunion. Le
     premier est la mesure, le second la vue. */
  const parClient = new Map<string, { nom: string; pays: string | null; ca: number }>();
  for (const v of ventesAnnee) {
    /* Les ventes dont la fiche a disparu se regroupent sur leur nom : les
       écarter ferait baisser le total et fausserait toutes les parts. */
    const cle = v.clientId ?? `nom:${v.clientNom}`;
    const acc = parClient.get(cle) ?? { nom: v.clientNom, pays: v.client?.pays ?? null, ca: 0 };
    acc.ca += montantDe(v);
    parClient.set(cle, acc);
  }

  const classementClients = [...parClient.entries()]
    .map(([id, c]) => ({ id, ...c, ca: Math.round(c.ca) }))
    .sort((a, b) => b.ca - a.ca || a.nom.localeCompare(b.nom));

  /* Le plus petit groupe de clients qui cumule 80 % du chiffre. C'est la
     mesure de Pareto proprement dite : si elle tombe à trois, le groupe tient
     sur trois comptes et la perte d'un seul se verrait immédiatement. */
  const SEUIL_PARETO = 0.8;
  let cumul = 0;
  let nbPareto = 0;
  for (const c of classementClients) {
    if (cumul >= caAnnee * SEUIL_PARETO) break;
    cumul += c.ca;
    nbPareto += 1;
  }

  const TETE = 20;
  const tete = classementClients.slice(0, TETE);
  const caTete = tete.reduce((s, c) => s + c.ca, 0);

  /* Les marchés, agrégés par code ISO et non par le texte saisi : « RDC » et
     « République démocratique du Congo » sont un seul pays sur la carte, et
     deux lignes dans la base. */
  type Marche = {
    iso: string;
    nom: string;
    clients: number;
    ca: number;
    benefice: number;
    nbVentes: number;
    commerciaux: Set<string>;
  };
  const carte = new Map<string, Marche>();
  const marcheDe = (iso: string, nom: string): Marche => {
    const existant = carte.get(iso);
    if (existant) return existant;
    const neuf: Marche = {
      iso,
      nom,
      clients: 0,
      ca: 0,
      benefice: 0,
      nbVentes: 0,
      commerciaux: new Set<string>(),
    };
    carte.set(iso, neuf);
    return neuf;
  };

  for (const p of fichesParPays) {
    const iso = isoDe(p.pays);
    if (iso === null) continue;
    marcheDe(iso, p.pays ?? iso).clients += p._count._all;
  }
  for (const v of ventesAnnee) {
    const iso = isoDe(v.client?.pays);
    if (iso === null) continue;
    const m = marcheDe(iso, v.client?.pays ?? iso);
    m.ca += montantDe(v);
    m.benefice += margeDe(v) ?? 0;
    m.nbVentes += 1;
    if (v.vendeurId) m.commerciaux.add(v.vendeurId);
  }
  /* Un commercial basé dans un pays le met sur la carte même sans vente : son
     marché existe, il n'a simplement rien produit cette année, et c'est
     précisément ce que le responsable vient y voir. */
  for (const m of membres) {
    const iso = isoDe(m.pays);
    if (iso === null) continue;
    marcheDe(iso, m.pays ?? iso).commerciaux.add(m.id);
  }

  /* Ce qui rapporte, par produit et par service.

     Classé au bénéfice et non au chiffre d'affaires : un produit qui sort en
     volume à faible marge occupe l'équipe sans nourrir le résultat, et c'est
     exactement ce qu'un classement au chiffre ne montre pas. Les lignes dont
     le prix d'achat manque n'entrent pas dans le cumul ; « nbSansCout » dit
     combien de ventes restent hors du compte, faute de quoi un produit encore
     à chiffrer paraîtrait sans intérêt. */
  const parProduit = new Map<
    string,
    { produit: string; benefice: number; ca: number; nbVentes: number; nbSansCout: number }
  >();
  for (const v of ventesAnnee) {
    const cle = v.produit.trim().toLowerCase();
    if (cle === "") continue;
    const acc = parProduit.get(cle) ?? {
      produit: v.produit.trim(),
      benefice: 0,
      ca: 0,
      nbVentes: 0,
      nbSansCout: 0,
    };
    const marge = margeDe(v);
    acc.ca += montantDe(v);
    acc.nbVentes += 1;
    if (marge === null) acc.nbSansCout += 1;
    else acc.benefice += marge;
    parProduit.set(cle, acc);
  }

  const classementProduits = [...parProduit.values()]
    .map((p) => ({ ...p, benefice: Math.round(p.benefice), ca: Math.round(p.ca) }))
    .sort((a, b) => b.benefice - a.benefice || a.produit.localeCompare(b.produit));

  const beneficeTotal = classementProduits.reduce((s, p) => s + p.benefice, 0);

  res.json({
    objectif: {
      annee: anneeEnCours.debut.getFullYear(),
      cible: cibleGroupe > 0 ? cibleGroupe : null,
      realise: Math.round(caAnnee),
      atteintePct: cibleGroupe > 0 ? Math.round((caAnnee / cibleGroupe) * 100) : null,
      partEcoulee: ecoulePct,
      nbAvecObjectif: lignes.filter((l) => l.cible !== null).length,
      effectif: lignes.length,
    },
    mois: {
      ca: Math.round(caMois),
      variationPct: variation(caMois, caMoisPrecedent),
    },
    pipeline: {
      pondere: Math.round(pipelinePondere),
      /* Ce qu'il resterait à faire une fois le pipeline converti. Négatif
         veut dire que l'objectif est couvert, et c'est une bonne nouvelle
         qu'aucun autre chiffre de l'écran ne donne. */
      resteApresPipeline:
        cibleGroupe > 0 ? Math.round(cibleGroupe - caAnnee - pipelinePondere) : null,
    },
    alertes: {
      sansObjectif: lignes.filter((l) => l.cible === null).length,
      sousTrajectoire: lignes.filter((l) => l.atteintePct !== null && l.atteintePct < ecoulePct)
        .length,
      silencieux: lignes.filter((l) => l.silencieux).length,
      seuilSilenceJours: SILENCE_JOURS,
    },
    commerciaux: lignes,
    parMois,
    portefeuille: {
      total: fichesParPays.reduce((s, p) => s + p._count._all, 0),
      /* Le pays manquant est compté à part plutôt qu'écarté : une centaine de
         fiches sans pays est une information sur la qualité de la base, pas
         un détail à masquer. */
      parPays: fichesParPays
        .map((p) => ({
          pays: p.pays,
          clients: p._count._all,
          ca: Math.round(
            ventesAnnee
              .filter((v) => (v.client?.pays ?? null) === p.pays)
              .reduce((s, v) => s + montantDe(v), 0)
          ),
        }))
        .sort((a, b) => b.clients - a.clients),
    },
    concentration: {
      /* Combien de clients font 80 % du chiffre, et ce que pèsent les vingt
         premiers. Null quand il n'y a pas de chiffre : zéro pour cent se
         lirait comme une absence de concentration alors qu'il n'y a rien à
         concentrer. */
      nbPourQuatreVingts: caAnnee > 0 ? nbPareto : null,
      nbClients: classementClients.length,
      partTetePct: caAnnee > 0 ? Math.round((caTete / caAnnee) * 100) : null,
      tete: tete.map((c) => ({
        id: c.id,
        nom: c.nom,
        pays: c.pays,
        ca: c.ca,
        partPct: caAnnee > 0 ? Math.round((c.ca / caAnnee) * 1000) / 10 : 0,
      })),
    },
    /* La carte : un enregistrement par pays où le groupe est présent, qu'il y
       ait des clients, des ventes ou un commercial. Les trois ne coïncident
       pas, et n'en retenir qu'un laisserait des marchés en gris : le Tchad a
       dix fiches et aucun vendeur, le Sénégal soixante-trois fiches et aucune
       vente cette année. */
    carte: [...carte.values()]
      .map((p) => ({
        iso: p.iso,
        nom: p.nom,
        clients: p.clients,
        ca: Math.round(p.ca),
        benefice: Math.round(p.benefice),
        nbVentes: p.nbVentes,
        nbCommerciaux: p.commerciaux.size,
      }))
      .sort((a, b) => b.ca - a.ca || b.clients - a.clients),
    produits: {
      beneficeTotal,
      nbProduits: classementProduits.length,
      /* Dix et non trois : l'encart n'en montre que trois, mais la fenêtre
         qu'il ouvre en montre davantage, et deux appels pour la même question
         se désynchronisent toujours. */
      tete: classementProduits.slice(0, 10).map((p) => ({
        produit: p.produit,
        benefice: p.benefice,
        ca: p.ca,
        nbVentes: p.nbVentes,
        nbSansCout: p.nbSansCout,
        partPct: beneficeTotal > 0 ? Math.round((p.benefice / beneficeTotal) * 1000) / 10 : 0,
      })),
    },
    parPays: [...parPays.entries()]
      .map(([pays, v]) => ({ pays, ca: Math.round(v.ca), nbVentes: v.nbVentes }))
      .sort((a, b) => b.ca - a.ca),
  });
});

/* ==========================================================================
   Un marché
   ========================================================================== */

/**
 * Le résumé d'un pays, atteint en cliquant sa forme sur la carte.
 *
 * La carte répond à « où sommes-nous » ; cet écran répond à « qu'y
 * faisons-nous ». Il reprend donc la structure du tableau de bord à l'échelle
 * d'un marché : ce qui a été vendu, par qui, à qui et de quoi.
 *
 * Le pays est désigné par son code ISO et non par son libellé : la base en
 * contient plusieurs orthographes pour le même pays, et une page par
 * orthographe ne compterait chaque fois qu'une partie des clients.
 *
 * Périmètre identique à celui du tableau de bord : le responsable commercial
 * voit sa force de vente, la direction voit l'entreprise.
 */
directionRouter.get("/pays/:iso", async (req, res) => {
  const iso = String(req.params.iso ?? "").toLowerCase();
  const maintenant = new Date();
  const anneeEnCours = fenetreDe("ANNEE", maintenant);
  const ecoulePct = Math.round(partEcoulee(anneeEnCours) * 100);

  const perimetre = await perimetreVentes(req.utilisateur!);
  const vendeurs = await perimetreVendeurs(req.utilisateur!);

  const [membres, ventes, fiches, objectifs] = await Promise.all([
    prisma.utilisateur.findMany({
      where: avec({ role: { in: [...ROLES_COMMERCIALE] }, actif: true }, vendeurs),
      select: { id: true, nomComplet: true, pays: true, fonction: true },
    }),
    prisma.vente.findMany({
      where: perimetre ?? undefined,
      orderBy: { dateVente: "desc" },
      select: {
        vendeurId: true,
        vendeurNom: true,
        produit: true,
        prixVente: true,
        prixAchat: true,
        quantite: true,
        dateVente: true,
        clientId: true,
        clientNom: true,
        client: { select: { pays: true } },
      },
    }),
    prisma.client.findMany({ select: { id: true, pays: true } }),
    prisma.objectifCommercial.findMany({
      where: {
        periode: "ANNEE",
        debut: new Date(Date.UTC(anneeEnCours.debut.getFullYear(), 0, 1)),
      },
      select: { utilisateurId: true, cibleCaXAF: true, fixeParEncadrement: true },
    }),
  ]);

  const nbClients = fiches.filter((f) => isoDe(f.pays) === iso).length;
  /* Un commercial est rattaché au marché s'il y est basé ou s'il y a vendu :
     l'organigramme et le terrain ne coïncident pas toujours, et n'en retenir
     qu'un ferait disparaître de la page celui qui porte le pays sans y être
     affecté. */
  const basesIci = new Set(membres.filter((m) => isoDe(m.pays) === iso).map((m) => m.id));

  const duPays = ventes.filter((v) => isoDe(v.client?.pays) === iso);
  if (nbClients === 0 && duPays.length === 0 && basesIci.size === 0) {
    return res.status(404).json({ error: "Aucune activité sur ce marché." });
  }

  const ventesAnnee = duPays.filter((v) => v.dateVente >= anneeEnCours.debut);
  const ca = ventesAnnee.reduce((s, v) => s + montantDe(v), 0);
  const benefice = ventesAnnee.reduce((s, v) => s + (margeDe(v) ?? 0), 0);
  const caEvalue = ventesAnnee
    .filter((v) => margeDe(v) !== null)
    .reduce((s, v) => s + montantDe(v), 0);

  /* Par commercial : son chiffre SUR CE MARCHÉ, pas son chiffre tout court.
     C'est la question de la page, et afficher son total aurait laissé croire
     que le pays pèse davantage qu'il ne pèse. */
  const parVendeur = new Map<
    string,
    { id: string; nom: string; ca: number; benefice: number; nbVentes: number; derniere: Date | null }
  >();
  for (const m of membres) {
    if (!basesIci.has(m.id)) continue;
    parVendeur.set(m.id, {
      id: m.id,
      nom: m.nomComplet,
      ca: 0,
      benefice: 0,
      nbVentes: 0,
      derniere: null,
    });
  }
  for (const v of ventesAnnee) {
    if (!v.vendeurId) continue;
    const acc = parVendeur.get(v.vendeurId) ?? {
      id: v.vendeurId,
      nom: v.vendeurNom,
      ca: 0,
      benefice: 0,
      nbVentes: 0,
      derniere: null as Date | null,
    };
    acc.ca += montantDe(v);
    acc.benefice += margeDe(v) ?? 0;
    acc.nbVentes += 1;
    if (!acc.derniere || v.dateVente > acc.derniere) acc.derniere = v.dateVente;
    parVendeur.set(v.vendeurId, acc);
  }

  const cibleDe = (id: string) => {
    const o = objectifs.find((x) => x.utilisateurId === id);
    return o?.cibleCaXAF === null || o?.cibleCaXAF === undefined ? null : Math.round(Number(o.cibleCaXAF));
  };

  const parClient = new Map<string, { nom: string; ca: number; benefice: number; nbVentes: number }>();
  for (const v of ventesAnnee) {
    const cle = v.clientId ?? `nom:${v.clientNom}`;
    const acc = parClient.get(cle) ?? { nom: v.clientNom, ca: 0, benefice: 0, nbVentes: 0 };
    acc.ca += montantDe(v);
    acc.benefice += margeDe(v) ?? 0;
    acc.nbVentes += 1;
    parClient.set(cle, acc);
  }

  const parProduit = new Map<string, { produit: string; ca: number; benefice: number; nbVentes: number }>();
  for (const v of ventesAnnee) {
    const cle = v.produit.trim().toLowerCase();
    if (cle === "") continue;
    const acc = parProduit.get(cle) ?? { produit: v.produit.trim(), ca: 0, benefice: 0, nbVentes: 0 };
    acc.ca += montantDe(v);
    acc.benefice += margeDe(v) ?? 0;
    acc.nbVentes += 1;
    parProduit.set(cle, acc);
  }

  /* Douze mois glissants, mois vides compris : un trou est une information. */
  const parMois: { mois: string; ca: number; benefice: number; nbVentes: number }[] = [];
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(maintenant.getFullYear(), maintenant.getMonth() - i, 1);
    parMois.push({
      mois: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      ca: 0,
      benefice: 0,
      nbVentes: 0,
    });
  }
  const indexMois = new Map(parMois.map((m, i) => [m.mois, i]));
  for (const v of duPays) {
    const cle = `${v.dateVente.getFullYear()}-${String(v.dateVente.getMonth() + 1).padStart(2, "0")}`;
    const i = indexMois.get(cle);
    if (i === undefined) continue;
    parMois[i].ca += montantDe(v);
    parMois[i].benefice += margeDe(v) ?? 0;
    parMois[i].nbVentes += 1;
  }
  for (const m of parMois) {
    m.ca = Math.round(m.ca);
    m.benefice = Math.round(m.benefice);
  }

  res.json({
    iso,
    /* Le libellé tel qu'il est écrit dans la base, pas celui de la carte :
       c'est celui que le responsable reconnaît dans ses fiches. */
    nom: duPays[0]?.client?.pays ?? fiches.find((f) => isoDe(f.pays) === iso)?.pays ?? iso,
    annee: anneeEnCours.debut.getFullYear(),
    partEcoulee: ecoulePct,
    chiffreAffaires: Math.round(ca),
    benefice: Math.round(benefice),
    margePct: caEvalue > 0 ? Math.round((benefice / caEvalue) * 100) : null,
    nbVentes: ventesAnnee.length,
    ventesSansCout: ventesAnnee.filter((v) => margeDe(v) === null).length,
    nbClients,
    clientsActifs: parClient.size,
    derniereVente: ventesAnnee[0]?.dateVente ?? null,
    commerciaux: [...parVendeur.values()]
      .map((v) => ({
        id: v.id,
        nom: v.nom,
        chiffreAffaires: Math.round(v.ca),
        benefice: Math.round(v.benefice),
        nbVentes: v.nbVentes,
        derniereVente: v.derniere,
        /* La cible porte sur toute son activité, pas sur ce marché : on la
           donne pour mémoire, sans taux d'atteinte, qui n'aurait aucun sens
           rapporté au seul chiffre du pays. */
        cibleAnnuelle: cibleDe(v.id),
        base: basesIci.has(v.id),
      }))
      .sort((a, b) => b.chiffreAffaires - a.chiffreAffaires || a.nom.localeCompare(b.nom)),
    clients: [...parClient.entries()]
      .map(([id, c]) => ({
        id: id.startsWith("nom:") ? null : id,
        nom: c.nom,
        chiffreAffaires: Math.round(c.ca),
        benefice: Math.round(c.benefice),
        nbVentes: c.nbVentes,
      }))
      .sort((a, b) => b.chiffreAffaires - a.chiffreAffaires)
      .slice(0, 10),
    produits: [...parProduit.values()]
      .map((p) => ({
        produit: p.produit,
        chiffreAffaires: Math.round(p.ca),
        benefice: Math.round(p.benefice),
        nbVentes: p.nbVentes,
      }))
      .sort((a, b) => b.benefice - a.benefice)
      .slice(0, 10),
    parMois,
  });
});
