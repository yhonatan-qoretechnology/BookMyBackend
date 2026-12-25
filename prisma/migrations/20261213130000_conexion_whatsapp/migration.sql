-- WhatsApp propio de cada negocio para sus campañas (Twilio o Meta).
-- CreateTable
CREATE TABLE "conexiones_whatsapp" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "proveedor" VARCHAR(10) NOT NULL,
    "numero" VARCHAR(20) NOT NULL,
    "credenciales" TEXT NOT NULL,
    "conectada_por_id" INTEGER,
    "verificada_en" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conexiones_whatsapp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "conexiones_whatsapp_empresa_id_key" ON "conexiones_whatsapp"("empresa_id");

-- AddForeignKey
ALTER TABLE "conexiones_whatsapp" ADD CONSTRAINT "conexiones_whatsapp_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

