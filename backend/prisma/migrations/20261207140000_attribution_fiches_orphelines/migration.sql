-- Attribution des fiches clients sans proprietaire.
--
-- Suite du rapatriement : un commercial vend dans son pays, et toute fiche a
-- un commercial. Les 1458 fiches issues de l'import n'appartenaient a personne
-- et n'etaient donc dans le portefeuille d'aucun territoire.
--
-- Trois temps : les fiches des pays sans commercial changent de pays, toutes
-- les fiches orphelines recoivent un proprietaire de leur pays, et la colonne
-- texte « commercialEnCharge » est alignee sur ce proprietaire.

-- 1. Les pays sans commercial.
--
-- Senegal, Republique democratique du Congo, Tchad, et les fiches sans pays du
-- tout : aucun compte n'y est affecte, et personne ne peut donc les porter.
-- Elles sont reparties sur les territoires couverts, leur ville effacee comme
-- lors du rapatriement : une ville de l'ancien pays serait fausse.
--
-- C'est un parti pris de jeu d'essai. Donner un territoire a un commercial
-- existant aurait garde ces marches vivants ; affecter quelqu'un a un pays est
-- une decision d'organisation, pas une donnee de test.
WITH territoires AS (
  SELECT "pays", row_number() OVER (ORDER BY "pays") - 1 AS rang,
         count(*) OVER () AS total
  FROM (SELECT DISTINCT "pays" FROM "Utilisateur"
        WHERE "role" IN ('COMMERCIAL', 'RESPONSABLE_COMMERCIAL')
          AND "actif" AND "pays" IS NOT NULL) t
),
aDeplacer AS (
  SELECT c."id", row_number() OVER (ORDER BY c."id") - 1 AS n
  FROM "Client" c
  WHERE c."proprietaireId" IS NULL
    AND (c."pays" IS NULL OR c."pays" NOT IN (SELECT "pays" FROM territoires))
)
UPDATE "Client" SET "pays" = territoires."pays", "ville" = NULL
FROM aDeplacer, territoires
WHERE "Client"."id" = aDeplacer."id"
  AND territoires.rang = aDeplacer.n % territoires.total;

-- 2. Un proprietaire pour chaque fiche, pris parmi les commerciaux de son pays.
--
-- Repartition a tour de role, ordonnee par identifiant de fiche : deux pays
-- comptent deux commerciaux, et les donner tous au premier par ordre
-- alphabetique aurait laisse l'autre avec un portefeuille vide.
WITH comm AS (
  SELECT "id", "pays",
         row_number() OVER (PARTITION BY "pays" ORDER BY "nomComplet") - 1 AS rang,
         count(*) OVER (PARTITION BY "pays") AS total
  FROM "Utilisateur"
  WHERE "role" IN ('COMMERCIAL', 'RESPONSABLE_COMMERCIAL') AND "actif" AND "pays" IS NOT NULL
),
cibles AS (
  SELECT c."id", c."pays",
         row_number() OVER (PARTITION BY c."pays" ORDER BY c."id") - 1 AS n
  FROM "Client" c WHERE c."proprietaireId" IS NULL
)
UPDATE "Client" SET "proprietaireId" = comm."id"
FROM cibles, comm
WHERE "Client"."id" = cibles."id"
  AND comm."pays" = cibles."pays"
  AND comm.rang = cibles.n % comm.total;

-- 3. La colonne texte suit.
--
-- « commercialEnCharge » vient des fichiers importes et portait des prenoms
-- seuls, parfois en majuscules, parfois celui d'un compte qui n'existe plus.
-- Elle affichait donc un nom qui contredisait le proprietaire reel de la
-- fiche. Elle prend celui du proprietaire.
UPDATE "Client" c
SET "commercialEnCharge" = u."nomComplet"
FROM "Utilisateur" u
WHERE u."id" = c."proprietaireId"
  AND c."commercialEnCharge" IS DISTINCT FROM u."nomComplet";
