-- Plantillas de mensaje de cada negocio para sus campañas (correo o WhatsApp).
-- CreateTable
CREATE TABLE "plantillas_mensaje" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "canal" VARCHAR(10) NOT NULL,
    "asunto" VARCHAR(200),
    "mensaje" TEXT NOT NULL,
    "imagenes" JSONB,
    "creado_por_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plantillas_mensaje_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "plantillas_mensaje_empresa_id_idx" ON "plantillas_mensaje"("empresa_id");

-- AddForeignKey
ALTER TABLE "plantillas_mensaje" ADD CONSTRAINT "plantillas_mensaje_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

