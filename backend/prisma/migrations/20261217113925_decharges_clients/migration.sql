-- CreateTable
CREATE TABLE "DechargeClient" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "nomFichier" TEXT NOT NULL,
    "typeMime" TEXT NOT NULL,
    "taille" INTEGER NOT NULL,
    "contenu" BYTEA NOT NULL,
    "objet" TEXT,
    "deposeeLe" TIMESTAMP(3) NOT NULL,
    "deposeParId" TEXT,
    "deposeParNom" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DechargeClient_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DechargeClient_clientId_idx" ON "DechargeClient"("clientId");

-- AddForeignKey
ALTER TABLE "DechargeClient" ADD CONSTRAINT "DechargeClient_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
