-- AlterTable
ALTER TABLE "insumos" ADD COLUMN     "sku" VARCHAR(60);

-- CreateTable
CREATE TABLE "cuentas_marketplace" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "plataforma" VARCHAR(10) NOT NULL,
    "alias" VARCHAR(80) NOT NULL,
    "vendedor_id" VARCHAR(80) NOT NULL,
    "mercado" VARCHAR(40) NOT NULL,
    "credenciales" TEXT NOT NULL,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "ultima_sincronizacion" TIMESTAMP(3),
    "ultimo_resultado" VARCHAR(500),
    "ultimo_ok" BOOLEAN,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cuentas_marketplace_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cuentas_marketplace_empresa_id_idx" ON "cuentas_marketplace"("empresa_id");

-- AddForeignKey
ALTER TABLE "cuentas_marketplace" ADD CONSTRAINT "cuentas_marketplace_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

