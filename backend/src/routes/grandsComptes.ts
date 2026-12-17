import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../lib/auth.js";
import { peut } from "../lib/permissions.js";
import { equipeDe } from "../lib/perimetreVentes.js";
import {
  COMPTES_PAR_COMMERCIAL,
  calculerEcheance,
  dateDeProlongation,
  type Echeance,
} from "../lib/grandsComptes.js";

export const grandsComptesRouter = Router();

const SELECTION = {
  id: true,
  clientId: true,
  titulaireId: true,
  titulaireNom: true,
  debutCycle: true,
  prolongeJusquau: true,
  libereLe: true,
  attribueParNom: true,
  client: {
    select: {
      id: true, nom: true, ville: true, pays: true, secteurActivite: true,
      emailContact: true, telephone: true, chiffreAffaires: true,
    },
  },
} as const;

type LigneBrute = Awaited<ReturnType<typeof chargerBruts>>[number];

async function chargerBruts(where: object) {
  return prisma.grandCompte.findMany({ where, select: SELECTION });
}

/**
 * La dernière vente de chaque titulaire sur son propre compte.
 *
 * Une seule requête groupée pour toute la liste : interroger les ventes compte
 * par compte ferait autant d'allers-retours que de grands comptes. Seules les
 * ventes DU TITULAIRE comptent, sinon la commande d'un collègue de passage
 * relancerait un cycle que le titulaire n'a pas mérité.
 */
async function dernieresVentes(lignes: LigneBrute[]): Promise<Map<string, Date>> {
  const couples = lignes.filter((l) => l.titulaireId);
  if (couples.length === 0) return new Map();

  const ventes = await prisma.vente.groupBy({
    by: ["clientId", "vendeurId"],
    where: {
      clientId: { in: couples.map((l) => l.clientId) },
      vendeurId: { in: [...new Set(couples.map((l) => l.titulaireId!))] },
    },
    _max: { dateVente: true },
  });

  const parCouple = new Map<string, Date>();
  for (const v of ventes) {
    if (!v.clientId || !v.vendeurId || !v._max.dateVente) continue;
    parCouple.set(`${v.clientId}:${v.vendeurId}`, v._max.dateVente);
  }
  return parCouple;
}

async function enrichir(lignes: LigneBrute[]) {
  const ventes = await dernieresVentes(lignes);
  return lignes.map((l) => {
    const derniereVente = l.titulaireId ? ventes.get(`${l.clientId}:${l.titulaireId}`) ?? null : null;
    const e: Echeance = calculerEcheance({
      debutCycle: l.debutCycle,
      prolongeJusquau: l.prolongeJusquau,
      libereLe: l.libereLe,
      derniereVente,
    });
    return {
      id: l.id,
      client: l.client,
      titulaireId: l.titulaireId,
      titulaireNom: l.titulaireNom,
      attribueParNom: l.attribueParNom,
      debutCycle: l.debutCycle,
      derniereVente,
      ...e,
    };
  });
}

/** Le plus urgent en tête : le retard, puis l'échéance la plus proche. */
const PAR_URGENCE = (a: { joursRestants: number | null }, b: { joursRestants: number | null }) =>
  (a.joursRestants ?? Number.MAX_SAFE_INTEGER) - (b.joursRestants ?? Number.MAX_SAFE_INTEGER);

/* ------------------------------------------------------------- Commercial */

/** Mes grands comptes, avec le délai qui me reste sur chacun. */
grandsComptesRouter.get("/miens", async (req, res) => {
  const lignes = await chargerBruts({ titulaireId: req.utilisateur!.id, libereLe: null });
  const enrichies = (await enrichir(lignes)).sort(PAR_URGENCE);
  res.json({
    comptes: enrichies,
    attendu: COMPTES_PAR_COMMERCIAL,
    enArbitrage: enrichies.filter((c) => c.etat === "EN_ARBITRAGE").length,
  });
});

/* -------------------------------------------------- Responsable commercial */

/**
 * Les titulaires que le lecteur a le droit de voir, ou null pour tous.
 *
 * Le test porte sur le ROLE et non sur une capacite, comme dans
 * perimetreVentes.ts et pour la meme raison : une surcharge de permissions
 * remplace la matrice, donc un perimetre fonde sur une capacite se viderait
 * sur les roles deja surcharges en production.
 */
async function titulairesVisibles(moi: { id: string; role: string }): Promise<string[] | null> {
  if (moi.role !== "RESPONSABLE_COMMERCIAL") return null;
  return equipeDe(moi.id);
}

grandsComptesRouter.get("/", requirePermission("grandsComptes.arbitrer"), async (req, res) => {
  const visibles = await titulairesVisibles(req.utilisateur!);
  const where = visibles === null ? {} : { OR: [{ titulaireId: { in: visibles } }, { titulaireId: null }] };

  const lignes = await chargerBruts(where);
  const enrichies = (await enrichir(lignes)).sort(PAR_URGENCE);

  /* Les commerciaux du périmètre, avec ce qu'ils portent : c'est ce qui permet
     au responsable de transférer sans surcharger quelqu'un, et de voir d'un
     coup d'œil qui n'a pas ses dix comptes. */
  const equipe = await prisma.utilisateur.findMany({
    where: {
      role: "COMMERCIAL",
      actif: true,
      ...(visibles === null ? {} : { id: { in: visibles } }),
    },
    select: { id: true, nomComplet: true, pays: true },
    orderBy: { nomComplet: "asc" },
  });

  res.json({
    comptes: enrichies,
    attendu: COMPTES_PAR_COMMERCIAL,
    equipe: equipe.map((u) => {
      const siens = enrichies.filter((c) => c.titulaireId === u.id && c.etat !== "LIBERE");
      return {
        ...u,
        total: siens.length,
        enArbitrage: siens.filter((c) => c.etat === "EN_ARBITRAGE").length,
        bientotEchus: siens.filter((c) => c.etat === "BIENTOT_ECHU").length,
      };
    }),
  });
});

/**
 * Les clients que le responsable peut encore ériger en grand compte.
 *
 * Ceux qui le sont déjà sont écartés : un compte n'a qu'un titulaire, et
 * proposer un client déjà confié ne mènerait qu'à un refus.
 */
grandsComptesRouter.get("/candidats", requirePermission("grandsComptes.arbitrer"), async (req, res) => {
  const q = String(req.query.q ?? "").trim();
  const pour = String(req.query.pour ?? "").trim();

  const titulaire = pour
    ? await prisma.utilisateur.findUnique({ where: { id: pour }, select: { pays: true } })
    : null;

  const clients = await prisma.client.findMany({
    where: {
      grandCompte: { is: null },
      ...(q ? { nom: { contains: q, mode: "insensitive" as const } } : {}),
      /* Le territoire d'abord : un commercial ne vend que dans son pays, lui
         proposer un compte d'ailleurs serait lui promettre l'impossible. */
      ...(titulaire?.pays ? { pays: titulaire.pays } : {}),
    },
    select: {
      id: true, nom: true, ville: true, pays: true, secteurActivite: true,
      chiffreAffaires: true, proprietaire: { select: { nomComplet: true } },
    },
    orderBy: [{ chiffreAffaires: "desc" }, { nom: "asc" }],
    take: 40,
  });

  res.json(clients);
});

const schemaAttribution = z.object({
  clientId: z.string().min(1),
  titulaireId: z.string().min(1),
});

grandsComptesRouter.post("/", requirePermission("grandsComptes.arbitrer"), async (req, res) => {
  const parse = schemaAttribution.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: "Client et commercial sont requis." });
  const { clientId, titulaireId } = parse.data;

  const [client, titulaire, moi] = await Promise.all([
    prisma.client.findUnique({ where: { id: clientId }, select: { id: true, nom: true, pays: true } }),
    prisma.utilisateur.findUnique({ where: { id: titulaireId }, select: { id: true, nomComplet: true, pays: true, role: true } }),
    prisma.utilisateur.findUnique({ where: { id: req.utilisateur!.id }, select: { nomComplet: true } }),
  ]);
  if (!client) return res.status(404).json({ error: "Client introuvable." });
  if (!titulaire) return res.status(404).json({ error: "Commercial introuvable." });

  if (titulaire.pays && client.pays && titulaire.pays !== client.pays) {
    return res.status(409).json({
      error: "HORS_TERRITOIRE",
      message: `Territoires différents : ${client.nom} (${client.pays}), ${titulaire.nomComplet} (${titulaire.pays}).`,
    });
  }

  const dejaConfie = await prisma.grandCompte.findUnique({
    where: { clientId },
    select: { id: true, titulaireNom: true, libereLe: true },
  });
  if (dejaConfie && !dejaConfie.libereLe) {
    return res.status(409).json({
      error: "DEJA_CONFIE",
      message: `Ce compte est déjà confié à ${dejaConfie.titulaireNom ?? "un commercial"}.`,
    });
  }

  const maintenant = new Date();
  const donnees = {
    titulaireId,
    titulaireNom: titulaire.nomComplet,
    debutCycle: maintenant,
    /* Une attribution ouvre un cycle neuf : la prolongation éventuelle d'un
       titulaire précédent ne se transmet pas avec le compte. */
    prolongeJusquau: null,
    libereLe: null,
    attribueParNom: moi?.nomComplet ?? null,
  };

  const gc = dejaConfie
    ? await prisma.grandCompte.update({ where: { id: dejaConfie.id }, data: donnees })
    : await prisma.grandCompte.create({ data: { clientId, ...donnees } });

  await prisma.mouvementGrandCompte.create({
    data: {
      grandCompteId: gc.id,
      type: "ATTRIBUTION",
      auteurNom: moi?.nomComplet ?? null,
      versNom: titulaire.nomComplet,
    },
  });

  res.status(201).json({ id: gc.id });
});

/** Charge un compte et vérifie qu'il relève bien du lecteur. */
async function compteDuPerimetre(id: string, moi: { id: string; role: string }) {
  const gc = await prisma.grandCompte.findUnique({
    where: { id },
    select: { ...SELECTION, id: true },
  });
  if (!gc) return { erreur: 404 as const, gc: null };
  const visibles = await titulairesVisibles(moi);
  if (visibles !== null && gc.titulaireId && !visibles.includes(gc.titulaireId)) {
    return { erreur: 404 as const, gc: null };
  }
  return { erreur: null, gc };
}

grandsComptesRouter.post("/:id/prolonger", requirePermission("grandsComptes.arbitrer"), async (req, res) => {
  const { erreur, gc } = await compteDuPerimetre(req.params.id, req.utilisateur!);
  if (erreur || !gc) return res.status(404).json({ error: "Compte introuvable." });

  const [enrichi] = await enrichir([gc]);
  if (!enrichi.prolongeable) {
    return res.status(409).json({
      error: "DEJA_PROLONGE",
      message: "Ce compte a déjà bénéficié de ses quatre semaines. Transférez-le ou libérez-le.",
    });
  }

  const moi = await prisma.utilisateur.findUnique({
    where: { id: req.utilisateur!.id },
    select: { nomComplet: true },
  });
  const jusquau = dateDeProlongation();

  await prisma.grandCompte.update({
    where: { id: gc.id },
    data: { prolongeJusquau: jusquau },
  });
  await prisma.mouvementGrandCompte.create({
    data: {
      grandCompteId: gc.id,
      type: "PROLONGATION",
      auteurNom: moi?.nomComplet ?? null,
      versNom: gc.titulaireNom,
      motif: typeof req.body?.motif === "string" ? req.body.motif.slice(0, 500) : null,
    },
  });

  res.json({ prolongeJusquau: jusquau });
});

const schemaTransfert = z.object({
  versUtilisateurId: z.string().min(1),
  motif: z.string().trim().min(3, "Le motif est requis.").max(500),
});

grandsComptesRouter.post("/:id/transferer", requirePermission("grandsComptes.arbitrer"), async (req, res) => {
  const parse = schemaTransfert.safeParse(req.body);
  if (!parse.success) {
    return res.status(400).json({ error: "MOTIF_REQUIS", message: parse.error.issues[0]?.message });
  }
  const { erreur, gc } = await compteDuPerimetre(req.params.id, req.utilisateur!);
  if (erreur || !gc) return res.status(404).json({ error: "Compte introuvable." });

  const [versUtilisateur, moi] = await Promise.all([
    prisma.utilisateur.findUnique({
      where: { id: parse.data.versUtilisateurId },
      select: { id: true, nomComplet: true, pays: true },
    }),
    prisma.utilisateur.findUnique({ where: { id: req.utilisateur!.id }, select: { nomComplet: true } }),
  ]);
  if (!versUtilisateur) return res.status(404).json({ error: "Commercial introuvable." });
  if (versUtilisateur.id === gc.titulaireId) {
    return res.status(400).json({ error: "Ce compte lui appartient déjà. Pour le lui laisser, prolongez." });
  }
  if (versUtilisateur.pays && gc.client.pays && versUtilisateur.pays !== gc.client.pays) {
    return res.status(409).json({
      error: "HORS_TERRITOIRE",
      message: `Territoires différents : ${gc.client.nom} (${gc.client.pays}), ${versUtilisateur.nomComplet} (${versUtilisateur.pays}).`,
    });
  }

  await prisma.$transaction([
    prisma.grandCompte.update({
      where: { id: gc.id },
      data: {
        titulaireId: versUtilisateur.id,
        titulaireNom: versUtilisateur.nomComplet,
        debutCycle: new Date(),
        // Le nouveau titulaire part sur trois mois pleins, sans traîner le
        // sursis accordé à celui qui le précédait.
        prolongeJusquau: null,
        libereLe: null,
        attribueParNom: moi?.nomComplet ?? null,
      },
    }),
    prisma.mouvementGrandCompte.create({
      data: {
        grandCompteId: gc.id,
        type: "TRANSFERT",
        auteurNom: moi?.nomComplet ?? null,
        deNom: gc.titulaireNom,
        versNom: versUtilisateur.nomComplet,
        motif: parse.data.motif,
      },
    }),
    /* Le portefeuille suit le grand compte : laisser la fiche au précédent
       titulaire lui donnerait un compte qu'il n'a plus à travailler. */
    prisma.client.update({
      where: { id: gc.clientId },
      data: { proprietaireId: versUtilisateur.id, commercialEnCharge: versUtilisateur.nomComplet },
    }),
  ]);

  res.json({ ok: true });
});

grandsComptesRouter.post("/:id/liberer", requirePermission("grandsComptes.arbitrer"), async (req, res) => {
  const { erreur, gc } = await compteDuPerimetre(req.params.id, req.utilisateur!);
  if (erreur || !gc) return res.status(404).json({ error: "Compte introuvable." });

  const moi = await prisma.utilisateur.findUnique({
    where: { id: req.utilisateur!.id },
    select: { nomComplet: true },
  });

  await prisma.grandCompte.update({
    where: { id: gc.id },
    data: { libereLe: new Date() },
  });
  await prisma.mouvementGrandCompte.create({
    data: {
      grandCompteId: gc.id,
      type: "LIBERATION",
      auteurNom: moi?.nomComplet ?? null,
      deNom: gc.titulaireNom,
      motif: typeof req.body?.motif === "string" ? req.body.motif.slice(0, 500) : null,
    },
  });

  /* La fiche client reste où elle est : libérer un grand compte le sort du
     dispositif, cela ne retire pas le client à celui qui le suit. */
  res.json({ ok: true });
});

/** L'historique d'un compte : c'est ce qui rend un arbitrage défendable. */
grandsComptesRouter.get("/:id/mouvements", async (req, res) => {
  const gc = await prisma.grandCompte.findUnique({
    where: { id: req.params.id },
    select: { id: true, titulaireId: true },
  });
  if (!gc) return res.status(404).json({ error: "Compte introuvable." });

  const autorise =
    gc.titulaireId === req.utilisateur!.id || peut(req.utilisateur!.role, "grandsComptes.arbitrer");
  if (!autorise) return res.status(403).json({ error: "Accès refusé." });

  const mouvements = await prisma.mouvementGrandCompte.findMany({
    where: { grandCompteId: gc.id },
    orderBy: { createdAt: "desc" },
  });
  res.json(mouvements);
});
