-- Separation de « utilisateurs.gerer » en deux capacites.
--
-- Cette capacite commandait a la fois l'administration des comptes et le droit
-- de fixer un objectif a un membre de son equipe. Le responsable commercial ne
-- voulait que le second, et recevait le premier par effet de bord : l'ecran des
-- comptes apparaissait dans son menu. L'encadrement a donc desormais sa propre
-- capacite, « objectifs.fixerAutrui ».
--
-- La matrice par defaut vit dans le code, mais les surcharges vivent en base et
-- REMPLACENT cette matrice. Sans reprise, un role surcharge garderait
-- « utilisateurs.gerer » sans la nouvelle capacite et perdrait silencieusement
-- le droit d'engager son equipe. On ajoute donc la nouvelle capacite partout ou
-- l'ancienne la portait.
UPDATE "PermissionsRole"
SET "permissions" = array_append("permissions", 'objectifs.fixerAutrui')
WHERE 'utilisateurs.gerer' = ANY ("permissions")
  AND NOT ('objectifs.fixerAutrui' = ANY ("permissions"));

-- Et on retire l'administration des comptes au seul role a qui elle n'etait
-- jamais destinee. Les autres roles surcharges la gardent : si quelqu'un l'a
-- cochee pour eux, c'etait un choix.
UPDATE "PermissionsRole"
SET "permissions" = array_remove("permissions", 'utilisateurs.gerer')
WHERE "role" = 'RESPONSABLE_COMMERCIAL';
