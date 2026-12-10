-- AlterTable
ALTER TABLE "empresas" ADD COLUMN     "nomina_config" JSONB;

-- AlterTable
ALTER TABLE "empresa_plan_pagos" ADD COLUMN     "metodo" VARCHAR(20),
ADD COLUMN     "moneda" VARCHAR(3);

-- AlterTable
ALTER TABLE "profesionales" ADD COLUMN     "tipo_contrato" VARCHAR(30);

-- AlterTable
ALTER TABLE "nomina_pagos" ADD COLUMN     "comprobante_url" TEXT;

-- CreateTable
CREATE TABLE "prospectos" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER,
    "nombre" VARCHAR(120) NOT NULL,
    "telefono" VARCHAR(30),
    "email" VARCHAR(160),
    "nota" VARCHAR(500),
    "origen" VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
    "estado" VARCHAR(20) NOT NULL DEFAULT 'NUEVO',
    "orden" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ultimo_contacto" TIMESTAMP(3),
    "creado_por" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prospectos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "prospectos_empresa_id_estado_orden_idx" ON "prospectos"("empresa_id", "estado", "orden");

-- CreateIndex
CREATE UNIQUE INDEX "prospectos_empresa_id_telefono_key" ON "prospectos"("empresa_id", "telefono");

