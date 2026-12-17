import { Router } from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { parseUploadedFile } from "../lib/fileParser.js";
import { prisma } from "../lib/prisma.js";
import { CLIENT_FIELD_KEYS, type ClientFieldKey } from "../lib/clientFields.js";
import { canoniserSecteur } from "../lib/secteurs.js";
import { requirePermission } from "../lib/auth.js";
import { peut } from "../lib/permissions.js";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

export const importRouter = Router();

// In-memory store of the last parsed file per upload, keyed by a token.
// Simple enough for a local single-user tool; avoids re-uploading for the commit step.
const pendingImports = new Map<string, { headers: string[]; rows: Record<string, unknown>[]; fileName: string; format: string }>();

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

  if (lot._count.clients > 0) {
    return res.status(409).json({
      error: "LOT_NON_VIDE",
      nbClients: lot._count.clients,
      message:
        `Ce lot porte encore ${lot._count.clients} fiche(s) client. ` +
        "Les supprimer avec lui les effacerait définitivement de la base centrale.",
    });
  }

  try {
    await prisma.importJob.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    res.status(400).json({ error: "Impossible de supprimer ce fichier importé.", details: String(err) });
  }
});

importRouter.post("/preview", requirePermission("clients.importer"), upload.single("file"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "Aucun fichier reçu." });
  }

  try {
    const { headers, rows } = parseUploadedFile(req.file.buffer, req.file.originalname, req.file.mimetype);
    const token = randomUUID();
    const format = req.file.originalname.split(".").pop() ?? "inconnu";
    pendingImports.set(token, { headers, rows, fileName: req.file.originalname, format });

    res.json({
      token,
      fileName: req.file.originalname,
      format,
      headers,
      sampleRows: rows.slice(0, 10),
      totalRows: rows.length,
      clientFields: CLIENT_FIELD_KEYS,
    });
  } catch (err) {
    res.status(400).json({ error: "Impossible de lire le fichier. Vérifiez le format (CSV, XLSX ou JSON).", details: String(err) });
  }
});

importRouter.post("/commit", requirePermission("clients.importer"), async (req, res) => {
  const { token, mapping } = req.body as { token: string; mapping: Record<string, ClientFieldKey | null> };

  const pending = pendingImports.get(token);
  if (!pending) {
    return res.status(404).json({ error: "Session d'import expirée. Merci de réimporter le fichier." });
  }

  const nomSourceHeader = Object.entries(mapping).find(([, field]) => field === "nom")?.[0];
  if (!nomSourceHeader) {
    return res.status(400).json({ error: "Le champ 'Nom du client' doit être mappé." });
  }

  /* Le pays du compte, quand il ne voit pas toute la base : l'import versait
     dans la base centrale des fiches de n'importe quel territoire, alors que
     la saisie manuelle impose depuis décembre 2026 le pays du commercial. La
     règle ne vaut rien si le fichier la contourne par le volume. */
  const moi = await prisma.utilisateur.findUnique({
    where: { id: req.utilisateur!.id },
    select: { pays: true, nomComplet: true },
  });
  const paysImpose = peut(req.utilisateur!.role, "clients.voirTous") ? null : moi?.pays ?? null;

  const importJob = await prisma.importJob.create({
    data: {
      nomFichier: pending.fileName,
      formatSource: pending.format,
      nbLignesTotal: pending.rows.length,
      nbLignesImportees: 0,
      nbErreurs: 0,
      mappingUtilise: mapping,
      importeParId: req.utilisateur!.id,
      importeParNom: moi?.nomComplet ?? null,
    },
  });

  const erreurs: { ligne: number; message: string }[] = [];
  let nbImportees = 0;
  let secteursRegroupes = 0;

  for (let i = 0; i < pending.rows.length; i++) {
    const row = pending.rows[i];
    // Le compte qui importe devient propriétaire des fiches créées : un
    // commercial retrouve ainsi ses propres prospects dans son périmètre.
    const clientData: Record<string, unknown> = {
      importJobId: importJob.id,
      proprietaireId: req.utilisateur!.id,
    };

    for (const [sourceHeader, targetField] of Object.entries(mapping)) {
      if (!targetField) continue;
      let value = row[sourceHeader];
      if (value === undefined || value === null || value === "") continue;

      if (targetField === "chiffreAffaires") {
        const num = typeof value === "number" ? value : parseFloat(String(value).replace(/[^\d.,-]/g, "").replace(",", "."));
        if (!isNaN(num)) clientData.chiffreAffaires = num;
        continue;
      }

      // Les secteurs sont ramenés à la taxonomie de l'ERP : sans ça, chaque
      // fichier apporte son propre vocabulaire et le ciblage devient inutilisable.
      if (targetField === "secteurActivite") {
        const brut = String(value).trim();
        const canonique = canoniserSecteur(brut);
        if (canonique) {
          if (canonique !== brut) secteursRegroupes++;
          clientData.secteurActivite = canonique;
        }
        continue;
      }

      clientData[targetField] = String(value).trim();
    }

    if (!clientData.nom) {
      erreurs.push({ ligne: i + 2, message: "Nom du client manquant." });
      continue;
    }

    // Après le mapping, pour que le pays du fichier ne reprenne pas le dessus.
    if (paysImpose) clientData.pays = paysImpose;

    try {
      await prisma.client.create({ data: clientData as never });
      nbImportees++;
    } catch (err) {
      erreurs.push({ ligne: i + 2, message: String(err) });
    }
  }

  await prisma.importJob.update({
    where: { id: importJob.id },
    data: { nbLignesImportees: nbImportees, nbErreurs: erreurs.length, erreurs },
  });

  pendingImports.delete(token);

  res.json({
    totalRows: pending.rows.length,
    importedRows: nbImportees,
    secteursRegroupes,
    errors: erreurs,
  });
});
