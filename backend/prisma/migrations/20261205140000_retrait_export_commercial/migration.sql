-- Retrait de l'export du portefeuille aux deux roles commerciaux.
--
-- L'export produit un fichier qui sort de l'outil, et un portefeuille client
-- part avec son detenteur le jour ou celui-ci change d'employeur. La
-- consultation reste entiere, c'est l'emport en bloc qui ferme.
--
-- La matrice par defaut vit dans le code, mais les surcharges vivent en base et
-- la REMPLACENT. Sans cette reprise, un role surcharge garderait la capacite et
-- le bouton resterait affiche la ou on vient de le retirer.
UPDATE "PermissionsRole"
SET "permissions" = array_remove("permissions", 'clients.exporter')
WHERE "role" IN ('COMMERCIAL', 'RESPONSABLE_COMMERCIAL');
