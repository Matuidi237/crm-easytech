-- Ni le commercial ni son responsable ne suppriment de la base client.
--
-- La matrice par defaut vit dans le code, mais une surcharge enregistree par
-- l'ecran des permissions la REMPLACE entierement. Retirer la capacite de
-- « permissions.ts » ne suffit donc pas : un role surcharge en production la
-- garderait, et le retrait n'aurait aucun effet la ou il compte.
--
-- La base client est centrale : ce qu'un commercial y verse appartient a
-- l'entreprise. La suppression d'une fiche est definitive, il n'existe aucune
-- corbeille, et celle d'un lot d'import emportait en cascade toutes les fiches
-- qu'il avait creees. Seule la direction en repond.
--
-- « clients.exporter » est retire au passage : il l'avait deja ete en decembre
-- 2026, mais une surcharge posterieure a cette date aurait pu le rendre. La
-- requete est idempotente, la repeter ne coute rien.
UPDATE "PermissionsRole"
SET "permissions" = array_remove(array_remove("permissions", 'clients.supprimer'), 'clients.exporter'),
    "modifiePar" = 'migration 20261217090000'
WHERE "role" IN ('COMMERCIAL', 'RESPONSABLE_COMMERCIAL')
  AND ('clients.supprimer' = ANY("permissions") OR 'clients.exporter' = ANY("permissions"));
