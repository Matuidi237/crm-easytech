-- CreateEnum
CREATE TYPE "TypeMouvementGrandCompte" AS ENUM ('ATTRIBUTION', 'PROLONGATION', 'TRANSFERT', 'LIBERATION');

-- CreateTable
CREATE TABLE "GrandCompte" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "titulaireId" TEXT,
    "titulaireNom" TEXT,
    "debutCycle" TIMESTAMP(3) NOT NULL,
    "prolongeJusquau" TIMESTAMP(3),
    "libereLe" TIMESTAMP(3),
    "attribueParNom" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GrandCompte_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MouvementGrandCompte" (
    "id" TEXT NOT NULL,
    "grandCompteId" TEXT NOT NULL,
    "type" "TypeMouvementGrandCompte" NOT NULL,
    "auteurNom" TEXT,
    "deNom" TEXT,
    "versNom" TEXT,
    "motif" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MouvementGrandCompte_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GrandCompte_clientId_key" ON "GrandCompte"("clientId");

-- CreateIndex
CREATE INDEX "GrandCompte_titulaireId_idx" ON "GrandCompte"("titulaireId");

-- CreateIndex
CREATE INDEX "MouvementGrandCompte_grandCompteId_idx" ON "MouvementGrandCompte"("grandCompteId");

-- AddForeignKey
ALTER TABLE "GrandCompte" ADD CONSTRAINT "GrandCompte_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GrandCompte" ADD CONSTRAINT "GrandCompte_titulaireId_fkey" FOREIGN KEY ("titulaireId") REFERENCES "Utilisateur"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MouvementGrandCompte" ADD CONSTRAINT "MouvementGrandCompte_grandCompteId_fkey" FOREIGN KEY ("grandCompteId") REFERENCES "GrandCompte"("id") ON DELETE CASCADE ON UPDATE CASCADE;
