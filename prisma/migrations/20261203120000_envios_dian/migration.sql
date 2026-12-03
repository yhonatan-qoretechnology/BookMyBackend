-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "envio_dian_id" INTEGER;

-- CreateTable
CREATE TABLE "envios_dian" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "estado" VARCHAR(20) NOT NULL DEFAULT 'ENVIADO',
    "total" DOUBLE PRECISION NOT NULL,
    "enviado_por" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "envios_dian_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "envios_dian_codigo_key" ON "envios_dian"("codigo");

-- CreateIndex
CREATE INDEX "envios_dian_empresa_id_created_at_idx" ON "envios_dian"("empresa_id", "created_at");

-- CreateIndex
CREATE INDEX "payments_envio_dian_id_idx" ON "payments"("envio_dian_id");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_envio_dian_id_fkey" FOREIGN KEY ("envio_dian_id") REFERENCES "envios_dian"("id") ON DELETE SET NULL ON UPDATE CASCADE;

