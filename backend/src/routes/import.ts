import { Router } from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../lib/auth.js";
import { peut } from "../lib/permissions.js";
import { ErreurFormat, extraireFiches } from "../lib/extraction/index.js";
import { rapprocher, type Rapprochement } from "../lib/rapprochement.js";
import { canoniserSecteur } from "../lib/secteurs.js";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

export const importRouter = Router();

/**
 * Les imports examinés, en attente de validation.
 *
 * Gardés en mémoire du processus : le fichier déposé n'est jamais écrit sur
 * disque, et son contenu ne survit pas à la décision. Une péremption a été
 * ajoutée en décembre 2026 : la table ne se vidait qu'au redémarrage, si bien
 * qu'un fichier de vingt mégaoctets déposé puis abandonné y restait des
 * semaines.
 */
const DUREE_EXAMEN = 30 * 60 * 1000;
type Examen = {
  nomFichier: string;
  format: string;
  rapprochements: Rapprochement[];
  depose: number;
  parQui: string;
};
const examens = new Map<string, Examen>();

function purger() {
  const limite = Date.now() - DUREE_EXAMEN;
  for (const [token, e] of examens) if (e.depose < limite) examens.delete(token);
}

/**
 * Les lots versés dans la base centrale.
 *
 * La route n'exigeait aucune capacité : tout compte connecté, y compris la
 * comptable, y lisait le nom des fichiers importés par tout le monde. Elle
 * demande maintenant le droit d'importer, et ne montre à celui qui ne voit pas
 * toute la base que ses propres versements.
 */
importRouter.get("/", requirePermission("clients.importer"), async (req, res) => {
  const jobs = await prisma.importJob.findMany({
    where: peut(req.utilisateur!.role, "clients.voirTous") ? {} : { importeParId: req.utilisateur!.id },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { clients: true } } },
  });

  res.json(
    jobs.map((job) => ({
      id: job.id,
      nomFichier: job.nomFichier,
      formatSource: job.formatSource,
      nbLignesTotal: job.nbLignesTotal,
      nbLignesImportees: job.nbLignesImportees,
      nbErreurs: job.nbErreurs,
      nbClientsActuels: job._count.clients,
      importeParNom: job.importeParNom,
      createdAt: job.createdAt,
    }))
  );
});

/**
 * Retire la trace d'un import, jamais les fiches qu'il a créées.
 *
 * « ImportJob.clients » est en cascade : supprimer le lot effaçait en silence
 * toutes les fiches qu'il avait versées, définitivement et sans corbeille.
 * Celui qui cliquait croyait ranger un historique de fichiers et vidait une
 * part de la base centrale. Tant qu'une seule fiche y est rattachée, le refus
 * est net et dit combien : à lui de les supprimer une par une s'il le veut
 * vraiment, ce qui laisse à chacune sa décision propre.
 */
importRouter.delete("/:id", requirePermission("clients.supprimer"), async (req, res) => {
  const lot = await prisma.importJob.findUnique({
    where: { id: req.params.id },
    select: { nomFichier: true, _count: { select: { clients: true } } },
  });
  if (!lot) return res.status(404).json({ error: "Fichier importé introuvable." });

  /* Emporter les fiches avec le lot reste refusé par défaut, et ce refus est
     le comportement normal : la cascade effaçait des centaines de fiches en
     silence, sur un écran qui annonçait un rangement d'historique.

     L'administrateur peut toutefois le demander, explicitement, lot par lot.
     Il doit nommer ce qu'il détruit : « avecFiches » porte le nom exact du
     fichier, que l'interface fait saisir à la main. Une case à cocher ou un
     confirm() auraient rouvert le piège, puisque l'un comme l'autre se
     cliquent sans lire. */
  const avecFiches = String(req.query.avecFiches ?? "");

  if (lot._count.clients > 0 && avecFiches !== lot.nomFichier) {
    return res.status(409).json({
      error: "LOT_NON_VIDE",
      nbClients: lot._count.clients,
      nomFichier: lot.nomFichier,
      message:
        `Ce lot porte encore ${lot._count.clients} fiche(s) client. ` +
        "Les supprimer avec lui les effacerait définitivement de la base centrale.",
    });
  }

  try {
    const supprime = await prisma.importJob.delete({
      where: { id: req.params.id },
      select: { nomFichier: true },
    });
    /* Ce que la cascade a emporté est dit dans la réponse : l'écran doit
       pouvoir annoncer un nombre, et non un vague succès. */
    res.json({ nomFichier: supprime.nomFichier, fichesSupprimees: lot._count.clients });
  } catch (err) {
    res.status(400).json({ error: "Impossible de supprimer ce fichier importé.", details: String(err) });
  }
});

/**
 * Lire le fichier, le confronter à la base, et rendre son verdict.
 *
 * Rien n'est écrit ici. L'écran qui suit montre ce qui entrera, ce qui
 * complétera une fiche existante et ce qui sera ignoré faute d'apporter quoi
 * que ce soit. Le commercial n'associe plus aucune colonne : la reconnaissance
 * se fait sur l'entête puis sur le contenu.
 */
/**
 * Le nom du fichier, lisible.
 *
 * multer rend « originalname » octet par octet, sans l'interpréter : un nom
 * accentué envoyé en UTF-8 par le navigateur arrivait « Base de donnÃ©e
 * Nigeria.xlsx » et restait ainsi dans l'historique des imports. On relit donc
 * ces octets comme de l'UTF-8, et on garde le nom d'origine si la relecture
 * n'a rien amélioré, pour ne pas abîmer un nom déjà correct.
 */
function nomLisible(brut: string): string {
  const relu = Buffer.from(brut, "latin1").toString("utf8");
  return relu.includes("�") ? brut : relu;
}

importRouter.post("/analyse", requirePermission("clients.importer"), upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Aucun fichier reçu." });
  purger();

  const nomFichier = nomLisible(req.file.originalname);

  let extraction;
  try {
    extraction = await extraireFiches(req.file.buffer, nomFichier, req.file.mimetype);
  } catch (err) {
    if (err instanceof ErreurFormat) {
      return res.status(415).json({ error: "FORMAT_NON_LU", cle: err.cle });
    }
    return res.status(400).json({ error: "LECTURE_IMPOSSIBLE", details: String(err) });
  }

  const voitTout = peut(req.utilisateur!.role, "clients.voirTous");
  const rapprochements = await rapprocher(extraction.fiches, req.utilisateur!, voitTout);

  /* Un commercial ne vend que dans son pays, et l'écriture rattachera donc
     toutes ces fiches au sien. Le dire avant plutôt qu'après : importer un
     fichier camerounais quand on couvre le Nigeria est une erreur de fichier,
     et elle se voit à ce moment-là, pas une fois la base remplie. */
  if (!voitTout && extraction.fiches.length > 0) {
    const moi = await prisma.utilisateur.findUnique({
      where: { id: req.utilisateur!.id },
      select: { pays: true },
    });
    if (moi?.pays) {
      extraction.diagnostics.push({
        niveau: "attention",
        cle: "extraction.paysImpose",
        valeurs: { pays: moi.pays },
      });
    }
  }

  const token = randomUUID();
  examens.set(token, {
    nomFichier,
    format: extraction.format,
    rapprochements,
    depose: Date.now(),
    parQui: req.utilisateur!.id,
  });

  res.json({
    token,
    nomFichier,
    format: extraction.format,
    colonnes: extraction.colonnes ?? null,
    diagnostics: extraction.diagnostics,
    lignesSansNom: extraction.lignesSansNom,
    resume: resumer(rapprochements),
    /* Le détail est plafonné : un fichier de plusieurs milliers de lignes
       rendrait la réponse illisible autant qu'énorme. Le résumé, lui, porte
       sur la totalité. */
    lignes: rapprochements.slice(0, 300),
    tronque: rapprochements.length > 300,
  });
});

function resumer(r: Rapprochement[]) {
  return {
    total: r.length,
    nouveaux: r.filter((x) => x.verdict === "NOUVEAU").length,
    enrichissements: r.filter((x) => x.verdict === "ENRICHISSEMENT").length,
    identiques: r.filter((x) => x.verdict === "IDENTIQUE").length,
    doublonsFichier: r.filter((x) => x.verdict === "DOUBLON_FICHIER").length,
    /* Ecartees faute de contact. Le filtre d'ecriture ne retient que les
       nouveaux et les enrichissements : elles ne sont donc pas versees sans
       qu'aucune garde supplementaire soit necessaire. */
    incomplets: r.filter((x) => x.verdict === "INCOMPLET").length,
    emailsGeneriques: r.filter((x) => x.emailGenerique).length,
    divergences: r.filter((x) => x.apports.some((a) => a.nature === "DIVERGENCE")).length,
    horsPortefeuille: r.filter((x) => x.existant && !x.existant.visible).length,
  };
}

/** Les champs qu'un apport peut remplir directement sur la fiche existante. */
const CHAMPS_REMPLISSABLES = new Set([
  "adressePhysique", "ville", "pays", "siteWeb", "emailContact", "telephone",
  "nomContactInterne", "secteurActivite", "notes",
]);

importRouter.post("/valider", requirePermission("clients.importer"), async (req, res) => {
  const { token, appliquerEnrichissements = true } = req.body as {
    token: string;
    appliquerEnrichissements?: boolean;
  };

  purger();
  const examen = examens.get(token);
  if (!examen) {
    return res.status(404).json({ error: "EXAMEN_EXPIRE" });
  }
  if (examen.parQui !== req.utilisateur!.id) {
    // Le jeton est le seul secret : il ne doit servir qu'à celui qui a déposé.
    return res.status(403).json({ error: "Cet examen appartient à un autre compte." });
  }

  const moi = await prisma.utilisateur.findUnique({
    where: { id: req.utilisateur!.id },
    select: { pays: true, nomComplet: true },
  });
  const paysImpose = peut(req.utilisateur!.role, "clients.voirTous") ? null : moi?.pays ?? null;

  const aEcrire = examen.rapprochements.filter(
    (r) => r.verdict === "NOUVEAU" || (appliquerEnrichissements && r.verdict === "ENRICHISSEMENT")
  );

  const lot = await prisma.importJob.create({
    data: {
      nomFichier: examen.nomFichier,
      formatSource: examen.format,
      nbLignesTotal: examen.rapprochements.length,
      nbLignesImportees: 0,
      nbErreurs: 0,
      mappingUtilise: { reconnaissanceAutomatique: true },
      importeParId: req.utilisateur!.id,
      importeParNom: moi?.nomComplet ?? null,
    },
  });

  const erreurs: { ligne: number | null; nom: string; message: string }[] = [];
  let crees = 0;
  let enrichis = 0;

  for (const r of aEcrire) {
    try {
      if (r.verdict === "NOUVEAU") {
        const donnees: Record<string, unknown> = {
          importJobId: lot.id,
          proprietaireId: req.utilisateur!.id,
          nom: r.nom,
        };
        for (const [champ, valeur] of Object.entries(r.champs)) {
          if (champ === "nom") continue;
          if (champ === "chiffreAffaires") {
            donnees.chiffreAffaires = valeur;
            continue;
          }
          if (champ === "secteurActivite") {
            const canonique = canoniserSecteur(String(valeur));
            if (canonique) donnees.secteurActivite = canonique;
            continue;
          }
          donnees[champ] = valeur;
        }
        // Après le reste, pour que le pays du fichier ne reprenne pas le dessus.
        if (paysImpose) donnees.pays = paysImpose;

        const supplementaires = [...r.emailsSupplementaires, ...r.telephonesSupplementaires];
        if (supplementaires.length) donnees.champsPersonnalises = { contactsSupplementaires: supplementaires };

        await prisma.client.create({ data: donnees as never });
        crees++;
        continue;
      }

      // Enrichissement d'une fiche existante.
      const majs: Record<string, unknown> = {};
      const nouveauxContacts: string[] = [];

      for (const a of r.apports) {
        if (a.nature === "AJOUT" && CHAMPS_REMPLISSABLES.has(String(a.champ))) {
          if (a.champ === "secteurActivite") {
            const c = canoniserSecteur(a.valeurApportee);
            if (c) majs.secteurActivite = c;
          } else if (a.champ === "pays" && paysImpose) {
            /* Un commercial ne rattache pas une fiche à un autre territoire,
               même en complétant un champ resté vide. */
            majs.pays = paysImpose;
          } else {
            majs[a.champ] = a.valeurApportee;
          }
          continue;
        }

        /* Un contact de plus ne remplace jamais celui qui est en place : on ne
           sait pas lequel est le bon, et effacer une coordonnée vérifiée pour
           la remplacer par celle d'un fichier serait la pire des issues. */
        if (a.champ === "emailSupplementaire" || a.champ === "telephoneSupplementaire") {
          nouveauxContacts.push(a.valeurApportee);
        } else if (a.nature === "DIVERGENCE" && (a.champ === "emailContact" || a.champ === "telephone")) {
          nouveauxContacts.push(a.valeurApportee);
        } else if (a.nature === "DIVERGENCE" && a.champ === "notes") {
          majs.notes = `${a.valeurActuelle}\n${a.valeurApportee}`;
        }
      }

      if (nouveauxContacts.length) {
        const actuel = await prisma.client.findUnique({
          where: { id: r.existant!.id },
          select: { champsPersonnalises: true },
        });
        const perso = (actuel?.champsPersonnalises as Record<string, unknown> | null) ?? {};
        const deja = Array.isArray(perso.contactsSupplementaires) ? (perso.contactsSupplementaires as string[]) : [];
        majs.champsPersonnalises = {
          ...perso,
          contactsSupplementaires: [...deja, ...nouveauxContacts],
        };
      }

      if (Object.keys(majs).length > 0) {
        await prisma.client.update({ where: { id: r.existant!.id }, data: majs });
        enrichis++;
      }
    } catch (err) {
      erreurs.push({ ligne: r.ligne, nom: r.nom, message: String(err) });
    }
  }

  await prisma.importJob.update({
    where: { id: lot.id },
    data: { nbLignesImportees: crees, nbErreurs: erreurs.length, erreurs },
  });

  examens.delete(token);

  res.json({
    crees,
    enrichis,
    ignores: examen.rapprochements.length - crees - enrichis - erreurs.length,
    erreurs,
    resume: resumer(examen.rapprochements),
  });
});
