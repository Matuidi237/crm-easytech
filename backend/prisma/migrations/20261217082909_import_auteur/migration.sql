-- AlterTable
ALTER TABLE "ImportJob" ADD COLUMN     "importeParId" TEXT,
ADD COLUMN     "importeParNom" TEXT;

-- CreateIndex
CREATE INDEX "ImportJob_importeParId_idx" ON "ImportJob"("importeParId");

-- AddForeignKey
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_importeParId_fkey" FOREIGN KEY ("importeParId") REFERENCES "Utilisateur"("id") ON DELETE SET NULL ON UPDATE CASCADE;
