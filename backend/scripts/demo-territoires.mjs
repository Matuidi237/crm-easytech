/**
 * Complète la force de vente à deux commerciaux par pays, et donne à chacun
 * de quoi exister à l'écran : des clients, des ventes, des objectifs.
 *
 *   node scripts/demo-territoires.mjs            crée ce qui manque
 *   node scripts/demo-territoires.mjs --etat     dit seulement ce qu'il y a
 *
 * Pourquoi ce script existe : après le rapatriement des fiches sur le pays de
 * leur commercial, trois marchés de la carte se sont vidés faute de quelqu'un
 * pour les porter. Une carte à cinq pays sur huit raconte mal l'activité d'un
 * groupe présent dans huit.
 *
 * Les comptes créés portent le préfixe « demo- » et les ventes le drapeau
 * « estDemo » : « npm run demo:dg:supprimer » les emporte comme les autres,
 * et la mise en production part donc d'une base propre.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();
const MOT_DE_PASSE = "DemoDG2026!";

/* Les huit marchés de la carte, et deux noms par marché. Les six comptes qui
   existent déjà ne sont pas recréés : le script complète, il ne refait pas. */
const TERRITOIRES = [
  { pays: "Cameroun", gens: [] },
  { pays: "Kenya", gens: [["demo-ke2", "Achieng OTIENO", "Commerciale grands comptes"]] },
  { pays: "Nigeria", gens: [["demo-ng2", "Chidi OKAFOR", "Commercial secteur public"]] },
  { pays: "Congo", gens: [["demo-cg2", "Brice MAKAYA", "Commercial"]] },
  {
    pays: "Côte d'Ivoire",
    gens: [["demo-ci2", "Aya KOUASSI", "Commerciale grands comptes"]],
  },
  {
    pays: "Sénégal",
    gens: [
      ["demo-sn1", "Fatou DIOP", "Commerciale grands comptes"],
      ["demo-sn2", "Mamadou NDIAYE", "Commercial"],
    ],
  },
  {
    pays: "République démocratique du Congo",
    gens: [
      ["demo-cd1", "Esther KABILA", "Commerciale grands comptes"],
      ["demo-cd2", "Patrick LUMBU", "Commercial secteur public"],
    ],
  },
  {
    pays: "Tchad",
    gens: [
      ["demo-td1", "Haoua ABAKAR", "Commerciale"],
      ["demo-td2", "Idriss MAHAMAT", "Commercial"],
    ],
  },
];

/* Le catalogue du jeu d'essai, repris de demo-direction pour que les
   classements de produits restent comparables d'un commercial à l'autre. */
const PRODUITS = [
  { produit: "Licences Microsoft 365", nature: "SERVICE", achat: 250000, vente: 400000 },
  { produit: "Serveur Dell PowerEdge", nature: "MATERIEL", achat: 1100000, vente: 1500000 },
  { produit: "Pare-feu Fortinet", nature: "MATERIEL", achat: 600000, vente: 900000 },
  { produit: "Formation cybersécurité", nature: "SERVICE", achat: 120000, vente: 300000 },
  { produit: "Audit infrastructure", nature: "SERVICE", achat: 800000, vente: 2200000 },
  { produit: "Maintenance annuelle", nature: "SERVICE", achat: 300000, vente: 750000 },
  { produit: "Postes de travail HP", nature: "MATERIEL", achat: 320000, vente: 450000 },
  { produit: "Hébergement cloud", nature: "SERVICE", achat: 180000, vente: 520000 },
];

/* Villes réelles par pays : une fiche « Nairobi, Tchad » se repère tout de
   suite et décrédibilise la démonstration. */
const VILLES = {
  Cameroun: ["Douala", "Yaoundé", "Bafoussam"],
  Kenya: ["Nairobi", "Mombasa", "Kisumu"],
  Nigeria: ["Lagos", "Abuja", "Port Harcourt"],
  Congo: ["Brazzaville", "Pointe-Noire"],
  "Côte d'Ivoire": ["Abidjan", "Yamoussoukro", "Bouaké"],
  Sénégal: ["Dakar", "Thiès", "Saint-Louis"],
  "République démocratique du Congo": ["Kinshasa", "Lubumbashi", "Goma"],
  Tchad: ["N'Djamena", "Moundou"],
};

/* Tirage reproductible : relancer le script deux fois doit donner la même
   base, sinon les chiffres d'une démonstration changent entre deux essais. */
let graine = 20261207;
function alea() {
  graine = (graine * 1103515245 + 12345) % 2147483648;
  return graine / 2147483648;
}
const piocher = (liste) => liste[Math.floor(alea() * liste.length)];
const entre = (min, max) => min + Math.floor(alea() * (max - min + 1));

async function etat() {
  const comm = await prisma.utilisateur.findMany({
    where: { role: { in: ["COMMERCIAL", "RESPONSABLE_COMMERCIAL"] }, actif: true, pays: { not: null } },
    select: { nomComplet: true, pays: true, _count: { select: { clientsPossedes: true, ventes: true } } },
    orderBy: [{ pays: "asc" }, { nomComplet: "asc" }],
  });
  console.log(`Force de vente : ${comm.length} comptes sur ${new Set(comm.map((c) => c.pays)).size} pays`);
  for (const c of comm) {
    console.log(`  ${c.pays.padEnd(34)} ${c.nomComplet.padEnd(22)} ${String(c._count.clientsPossedes).padStart(4)} clients, ${String(c._count.ventes).padStart(3)} ventes`);
  }
  console.log(`\nclients ${await prisma.client.count()} | ventes ${await prisma.vente.count()}`);
}

async function peupler() {
  const hash = await bcrypt.hash(MOT_DE_PASSE, 10);
  const responsable = await prisma.utilisateur.findUnique({ where: { identifiant: "demo-resp" } });

  /* 1. Les comptes manquants. */
  let crees = 0;
  for (const { pays, gens } of TERRITOIRES) {
    for (const [identifiant, nomComplet, fonction] of gens) {
      const deja = await prisma.utilisateur.findUnique({ where: { identifiant } });
      if (deja) continue;
      await prisma.utilisateur.create({
        data: {
          identifiant,
          nomComplet,
          fonction,
          role: "COMMERCIAL",
          pays,
          email: `${identifiant.replace("demo-", "")}@easytechgroup.net`,
          motDePasseHash: hash,
          /* Rattachés au responsable commercial : sans cela ils sortent de son
             périmètre et son tableau de bord les ignore. */
          responsableId: responsable?.id ?? null,
        },
      });
      crees++;
    }
  }
  console.log(`comptes créés : ${crees}`);

  const commerciaux = await prisma.utilisateur.findMany({
    where: { role: { in: ["COMMERCIAL", "RESPONSABLE_COMMERCIAL"] }, actif: true, pays: { not: null } },
    select: { id: true, nomComplet: true, pays: true },
    orderBy: { nomComplet: "asc" },
  });
  const parPays = new Map();
  for (const c of commerciaux) {
    if (!parPays.has(c.pays)) parPays.set(c.pays, []);
    parPays.get(c.pays).push(c);
  }

  /* 2. Des clients pour les pays qui n'en ont plus.
     Les marchés vidés par le rapatriement en reçoivent de neufs plutôt qu'on
     ne déplace des fiches existantes : déménager un client d'un pays à l'autre
     fausserait l'historique de ses ventes. */
  const SUFFIXES = ["SARL", "LTD", "GROUP", "SA", "HOLDING", "SERVICES", "TRADING", "INDUSTRIES"];
  const RACINES = [
    "Atlas", "Baobab", "Cristal", "Delta", "Elite", "Fusion", "Granit", "Horizon",
    "Ivoire", "Jade", "Kalahari", "Lumière", "Meridien", "Nova", "Océan", "Palmier",
    "Quartz", "Rubis", "Sahel", "Tropic", "Univers", "Victoria", "Zénith", "Alizé",
  ];
  const SECTEURS = [
    "Banque & finance", "Télécoms", "Énergie", "Santé", "Commerce & distribution",
    "Secteur public & institutions", "Transport & logistique", "Industrie",
  ];

  let clientsCrees = 0;
  for (const [pays, gens] of parPays) {
    const existants = await prisma.client.count({ where: { pays } });
    /* Vingt-quatre fiches par pays au minimum : de quoi remplir un portefeuille
       et un classement sans noyer la démonstration. */
    const aCreer = Math.max(0, 24 - existants);
    for (let i = 0; i < aCreer; i++) {
      const proprietaire = gens[i % gens.length];
      await prisma.client.create({
        data: {
          nom: `${piocher(RACINES)} ${piocher(SUFFIXES)}`,
          pays,
          ville: piocher(VILLES[pays] ?? [pays]),
          secteurActivite: piocher(SECTEURS),
          proprietaireId: proprietaire.id,
          commercialEnCharge: proprietaire.nomComplet,
          emailContact: `contact${entre(10, 99)}@exemple.africa`,
        },
      });
      clientsCrees++;
    }
  }
  console.log(`clients créés : ${clientsCrees}`);

  /* 3. Équilibrer les portefeuilles à l'intérieur d'un pays.
     Les fiches importées s'étaient toutes rangées derrière le premier
     commercial du pays : 859 d'un côté, zéro de l'autre. Un collègue arrivé
     après n'a aucune raison de commencer à vide, et un portefeuille désert
     rend sa fiche illisible. Le pays ne change pas, seul le nom change. */
  let transferes = 0;
  for (const [pays, gens] of parPays) {
    if (gens.length < 2) continue;
    const fiches = await prisma.client.findMany({
      where: { pays },
      select: { id: true },
      orderBy: { id: "asc" },
    });
    for (const [i, f] of fiches.entries()) {
      const cible = gens[i % gens.length];
      const maj = await prisma.client.updateMany({
        where: { id: f.id, NOT: { proprietaireId: cible.id } },
        data: { proprietaireId: cible.id, commercialEnCharge: cible.nomComplet },
      });
      transferes += maj.count;
    }
  }
  console.log(`fiches rééquilibrées : ${transferes}`);

  /* 4. Des ventes pour qui n'en a pas.
     Étalées sur l'année en cours pour que la courbe mensuelle ait une forme,
     et sur les clients du commercial lui-même : une vente à un client d'un
     autre pays contredirait la règle qu'on vient de poser. */
  const annee = new Date().getFullYear();
  const dernierMois = new Date().getMonth();
  let ventesCreees = 0;
  let rang = (await prisma.vente.count()) + 7000;

  for (const c of commerciaux) {
    const deja = await prisma.vente.count({ where: { vendeurId: c.id } });
    if (deja >= 8) continue;
    const clients = await prisma.client.findMany({
      where: { proprietaireId: c.id },
      select: { id: true, nom: true },
      take: 40,
    });
    if (clients.length === 0) continue;

    for (let i = deja; i < entre(9, 14); i++) {
      const p = piocher(PRODUITS);
      const client = piocher(clients);
      const mois = entre(0, dernierMois);
      const quantite = entre(1, 9);
      rang++;
      await prisma.vente.create({
        data: {
          clientId: client.id,
          clientNom: client.nom,
          vendeurId: c.id,
          vendeurNom: c.nomComplet,
          produit: p.produit,
          nature: p.nature,
          quantite,
          prixVente: p.vente,
          /* Une vente sur six attend encore son prix d'achat : c'est l'état
             réel d'une base vivante, et l'écran « À chiffrer » doit avoir de
             quoi montrer. */
          prixAchat: alea() < 0.17 ? null : p.achat,
          referenceCommande: `SO-${String(rang).padStart(5, "0")}`,
          dateVente: new Date(annee, mois, entre(1, 27), 9, 0, 0),
          estDemo: true,
        },
      });
      ventesCreees++;
    }
  }
  console.log(`ventes créées : ${ventesCreees}`);
}

const mode = process.argv[2];
if (mode === "--etat") {
  await etat();
} else {
  await peupler();
  console.log("");
  await etat();
}
await prisma.$disconnect();
