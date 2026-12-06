-- Naissance de « cotations.soumettre ».
--
-- La route de soumission ne verifiait aucun droit : tout compte authentifie
-- pouvait deposer une demande, le chef de projet y compris, qui se la voyait
-- affecter a lui-meme par la repartition automatique. Le droit existe
-- desormais, et il va a qui vend.
--
-- La matrice par defaut vit dans le code, mais les surcharges vivent en base et
-- la REMPLACENT. Sans cette reprise, un role surcharge perdrait le droit de
-- soumettre du jour au lendemain, sans que rien ne l'explique.
--
-- Le critere : porter un portefeuille, ce que dit « clients.creer » pour les
-- commerciaux, ou tout administrer, ce que dit « permissions.gerer ». Un role
-- surcharge qui traite les cotations sans vendre, le chef de projet, n'entre
-- dans aucun des deux et reste donc sans ce droit, ce qui est le but.
UPDATE "PermissionsRole"
SET "permissions" = array_append("permissions", 'cotations.soumettre')
WHERE "role" IN ('COMMERCIAL', 'RESPONSABLE_COMMERCIAL', 'DG', 'ADMIN')
  AND NOT ('cotations.soumettre' = ANY ("permissions"));
