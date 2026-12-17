-- Le droit d'arbitrer les grands comptes, porte sur les roles surcharges.
--
-- La matrice par defaut vit dans le code, mais une surcharge enregistree par
-- l'ecran des permissions la REMPLACE entierement. Une capacite nouvelle
-- n'atteint donc jamais un role deja surcharge en production : le responsable
-- commercial verrait sa page d'arbitrage vide, sans qu'aucun message ne lui
-- dise pourquoi. C'est le piege documente dans CLAUDE.md, et il se paie a
-- chaque fois qu'on l'oublie.
UPDATE "PermissionsRole"
SET "permissions" = array_append("permissions", 'grandsComptes.arbitrer'),
    "modifiePar" = 'migration 20261217140000'
WHERE "role" IN ('RESPONSABLE_COMMERCIAL', 'DG', 'ADMIN')
  AND NOT ('grandsComptes.arbitrer' = ANY("permissions"));
