-- Bookmy Platino: nivel por encima de Pro (lo activa el superadmin).
ALTER TABLE "empresas" ADD COLUMN "platino" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "platino_hasta" TIMESTAMP(3);

-- Contabilidad · Centro documental.
CREATE TYPE "TipoDocumentoContable" AS ENUM ('CONTRATO', 'FACTURA_VENTA', 'FACTURA_COMPRA', 'COMPROBANTE', 'EXTRACTO', 'IMPUESTO', 'NOMINA', 'OTRO');

CREATE TABLE "documentos_contables" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "tipo" "TipoDocumentoContable" NOT NULL DEFAULT 'OTRO',
    "titulo" VARCHAR(160) NOT NULL,
    "notas" VARCHAR(1000),
    "tercero" VARCHAR(160),
    "numero" VARCHAR(60),
    "importe" DOUBLE PRECISION,
    "fecha_documento" DATE,
    "vence_el" DATE,
    "etiquetas" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "archivo_ruta" VARCHAR(300) NOT NULL,
    "archivo_nombre" VARCHAR(200) NOT NULL,
    "mime_type" VARCHAR(120) NOT NULL,
    "tamano" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "subido_por_id" INTEGER,
    "eliminado_en" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "documentos_contables_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "documentos_contables_empresa_id_eliminado_en_created_at_idx" ON "documentos_contables"("empresa_id", "eliminado_en", "created_at");
CREATE INDEX "documentos_contables_empresa_id_tipo_idx" ON "documentos_contables"("empresa_id", "tipo");
CREATE INDEX "documentos_contables_empresa_id_vence_el_idx" ON "documentos_contables"("empresa_id", "vence_el");
CREATE INDEX "documentos_contables_empresa_id_sha256_idx" ON "documentos_contables"("empresa_id", "sha256");

ALTER TABLE "documentos_contables" ADD CONSTRAINT "documentos_contables_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "documentos_contables" ADD CONSTRAINT "documentos_contables_subido_por_id_fkey" FOREIGN KEY ("subido_por_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
