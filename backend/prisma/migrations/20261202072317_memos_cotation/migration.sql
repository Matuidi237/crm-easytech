-- CreateTable
CREATE TABLE "MemoCotation" (
    "id" TEXT NOT NULL,
    "demandeId" TEXT NOT NULL,
    "auteurId" TEXT,
    "auteurNom" TEXT NOT NULL,
    "texte" TEXT NOT NULL,
    "couleur" TEXT NOT NULL DEFAULT 'JAUNE',
    "estDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemoCotation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemoCotation_demandeId_createdAt_idx" ON "MemoCotation"("demandeId", "createdAt");

-- CreateIndex
CREATE INDEX "MemoCotation_auteurId_idx" ON "MemoCotation"("auteurId");

-- CreateIndex
CREATE INDEX "MemoCotation_estDemo_idx" ON "MemoCotation"("estDemo");

-- AddForeignKey
ALTER TABLE "MemoCotation" ADD CONSTRAINT "MemoCotation_demandeId_fkey" FOREIGN KEY ("demandeId") REFERENCES "DemandeCotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemoCotation" ADD CONSTRAINT "MemoCotation_auteurId_fkey" FOREIGN KEY ("auteurId") REFERENCES "Utilisateur"("id") ON DELETE SET NULL ON UPDATE CASCADE;
