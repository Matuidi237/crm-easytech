-- Retrait de l'etape « prise en charge » du circuit des cotations.
--
-- Le circuit reel n'en compte pas : la demande est affectee automatiquement
-- des la soumission, elle reste non traitee jusqu'a ce que le chef de projet
-- rende son chiffrage, et elle sort quand le commercial confirme reception.
-- Le bouton qui declarait « je commence » faisait porter au chef de projet une
-- declaration de plus sans que personne ne la lise.
--
-- Les dossiers VIVANTS qui portent encore « EN_COURS » repassent non traites :
-- le statut n'est plus produit, et le laisser afficherait « en traitement » un
-- etat que plus rien ne peut faire avancer.
UPDATE "DemandeCotation"
SET "statut" = 'NON_TRAITEE'
WHERE "statut" = 'EN_COURS';

-- « priseEnChargeLe », « traiteParId » et « traiteParNom » ne sont PAS effaces.
-- Ces dossiers ont bien ete pris en charge, a une date reelle, par quelqu'un :
-- effacer la trace reecrirait leur histoire. Les colonnes restent, plus rien
-- ne les ecrit a la prise en charge, et « traitePar » est desormais renseigne
-- au moment ou la cotation est rendue.
--
-- La valeur EN_COURS reste declaree dans l'enumeration : des demandes cloturees
-- l'ont portee, et les toucher reviendrait au meme probleme.
