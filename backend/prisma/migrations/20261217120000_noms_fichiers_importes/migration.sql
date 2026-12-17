-- Reparer les noms de fichiers importes, mal encodes a l'enregistrement.
--
-- multer rend « originalname » octet par octet sans l'interpreter : un nom
-- accentue envoye en UTF-8 par le navigateur etait stocke tel quel, si bien
-- que « Base de donnée Nigeria.xlsx » s'affichait « Base de donnÃ©e
-- Nigeria.xlsx » dans l'historique. Le code ne refait plus l'erreur ; cette
-- migration repare ce qui est deja en base.
--
-- Seuls les noms portant une sequence de double encodage sont touches, et la
-- conversion est tentee dans un bloc qui retombe sur la valeur d'origine si
-- elle echoue : un nom contenant un caractere hors LATIN1 ferait lever
-- convert_to, et perdre un nom vaudrait moins que de le laisser laid.
DO $$
DECLARE
  ligne RECORD;
  repare TEXT;
BEGIN
  FOR ligne IN
    SELECT "id", "nomFichier" FROM "ImportJob"
    WHERE "nomFichier" ~ '(Ã|Â|â€)'
  LOOP
    BEGIN
      repare := convert_from(convert_to(ligne."nomFichier", 'LATIN1'), 'UTF8');
      IF repare IS NOT NULL AND repare <> ligne."nomFichier" THEN
        UPDATE "ImportJob" SET "nomFichier" = repare WHERE "id" = ligne."id";
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- Nom non convertible : on le laisse intact plutot que de le casser.
      NULL;
    END;
  END LOOP;
END $$;
