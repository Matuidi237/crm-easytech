import { PrismaClient } from "@prisma/client";

/* Renommage de deux comptes de démonstration sans toucher à leur identifiant
   ni à leur mot de passe : la connexion se fait par `identifiant`, donc
   changer le nom affiché et l'adresse ne change rien aux accès.
   Le nom du vendeur est recopié dans une dizaine de colonnes de trace
   (`vendeurNom`, `commercialEnCharge`, `definiParNom`...) qui n'ont pas de clé
   étrangère, exprès : un compte fermé ne doit pas effacer l'auteur d'un
   engagement. Conséquence, un renommage doit les reprendre une à une, sinon
   l'ancien nom continue de s'afficher sur l'historique.
   L'égalité est stricte et non une recherche partielle : « Victor » apparaît
   aussi dans des noms de clients et des adresses, qui n'ont rien à voir. */
const prisma = new PrismaClient();

const RENOMMAGES = [
  {
    identifiant: "demo-resp",
    ancien: "Paul Responsable",
    nomComplet: "Yanike TANKOU",
    email: "yanike.tankou@easytechgroup.net",
    fonction: "Responsable commercial",
  },
  {
    identifiant: "demo-victor",
    ancien: "Victor Vendeur",
    nomComplet: "Rachel MANDOMBO",
    email: "rachel.mandombo@easytechgroup.net",
    fonction: "Commerciale",
  },
];

/* Table, colonne : toutes celles qui gardent un nom de personne en clair. */
const TRACES = [
  ["Client", "commercialEnCharge"],
  ["Client", "nomContactInterne"],
  ["Vente", "vendeurNom"],
  ["SaisieTemps", "clientNom"],
  ["DemandeCotation", "commercialNom"],
  ["Opportunite", "commercialNom"],
  ["PieceCotation", "deposeParNom"],
  ["MemoCotation", "auteurNom"],
  ["ObjectifCommercial", "definiParNom"],
];

for (const r of RENOMMAGES) {
  const u = await prisma.utilisateur.findUnique({ where: { identifiant: r.identifiant } });
  if (!u) {
    console.log(`${r.identifiant} : absent, rien a faire`);
    continue;
  }
  await prisma.utilisateur.update({
    where: { id: u.id },
    data: { nomComplet: r.nomComplet, email: r.email, fonction: r.fonction },
  });
  let total = 0;
  for (const [table, col] of TRACES) {
    const n = await prisma.$executeRawUnsafe(
      `update "${table}" set "${col}" = $1 where "${col}" = $2`,
      r.nomComplet,
      r.ancien
    );
    if (n > 0) {
      console.log(`  ${table}.${col} : ${n}`);
      total += n;
    }
  }
  console.log(`${r.identifiant} : ${r.ancien} devient ${r.nomComplet}, ${total} trace(s) reprise(s)`);
}

await prisma.$disconnect();
