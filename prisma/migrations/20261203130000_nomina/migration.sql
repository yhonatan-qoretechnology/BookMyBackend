-- AlterTable
ALTER TABLE "profesionales" ADD COLUMN     "cargo" VARCHAR(80),
ADD COLUMN     "comision_pct" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "departamento" VARCHAR(60),
ADD COLUMN     "metodo_pago_nomina" VARCHAR(20) NOT NULL DEFAULT 'TRANSFERENCIA',
ADD COLUMN     "pagas_anuales" INTEGER NOT NULL DEFAULT 14,
ADD COLUMN     "retencion_irpf" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "salario_base" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "nomina_pagos" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "sede_id" INTEGER NOT NULL,
    "profesional_id" INTEGER NOT NULL,
    "periodo" VARCHAR(7) NOT NULL,
    "comprobante" VARCHAR(30) NOT NULL,
    "pais" CHAR(2) NOT NULL,
    "moneda" VARCHAR(3) NOT NULL,
    "salario_base" DOUBLE PRECISION NOT NULL,
    "comisiones" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "otros_devengos" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "devengado" DOUBLE PRECISION NOT NULL,
    "deducciones" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "neto" DOUBLE PRECISION NOT NULL,
    "detalle" JSONB NOT NULL,
    "metodo" VARCHAR(20) NOT NULL,
    "estado" VARCHAR(15) NOT NULL DEFAULT 'PENDIENTE',
    "fecha_pago" TIMESTAMP(3),
    "procesado_por" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "nomina_pagos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "nomina_pagos_empresa_id_periodo_idx" ON "nomina_pagos"("empresa_id", "periodo");

-- CreateIndex
CREATE UNIQUE INDEX "nomina_pagos_profesional_id_periodo_key" ON "nomina_pagos"("profesional_id", "periodo");

-- CreateIndex
CREATE UNIQUE INDEX "nomina_pagos_empresa_id_comprobante_key" ON "nomina_pagos"("empresa_id", "comprobante");

-- AddForeignKey
ALTER TABLE "nomina_pagos" ADD CONSTRAINT "nomina_pagos_profesional_id_fkey" FOREIGN KEY ("profesional_id") REFERENCES "profesionales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

