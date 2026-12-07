-- Un commercial ne vend que dans son pays : les fiches existantes y rentrent.
--
-- Jusqu'ici le pays d'un client etait independant du territoire de son
-- commercial, et le schema le disait explicitement. La regle a change : le
-- commercial saisit ses clients, ils lui sont rattaches, et ils sont de son
-- pays. Les nouvelles fiches le sont deja, imposees par la route de creation ;
-- celles d'avant sont rapatriees ici.
--
-- Perimetre : les fiches dont le PROPRIETAIRE est un commercial ou un
-- responsable commercial ayant un pays renseigne. C'est le proprietaire qui
-- fait foi, pas la colonne texte « commercialEnCharge » : celle-ci vient des
-- fichiers importes et ne designe pas toujours un compte de l'outil.
--
-- Hors perimetre, et volontairement intactes : les fiches sans proprietaire,
-- de loin les plus nombreuses, qui viennent de l'import et n'appartiennent a
-- personne ; celles d'un compte de direction, qui n'a pas de territoire.
--
-- La VILLE est effacee quand le pays change. « Nairobi, Cameroun » serait faux,
-- et une case vide vaut mieux qu'une adresse qui ment : la ville se ressaisit,
-- une erreur qu'on ne voit pas se propage.
UPDATE "Client" c
SET "pays" = u."pays",
    "ville" = NULL
FROM "Utilisateur" u
WHERE u."id" = c."proprietaireId"
  AND u."role" IN ('COMMERCIAL', 'RESPONSABLE_COMMERCIAL')
  AND u."pays" IS NOT NULL
  AND c."pays" IS DISTINCT FROM u."pays";
