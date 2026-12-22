-- Asistente Bookmy en el panel del negocio (dueño y admin de sede, con Pro
-- o Platino). Solo añade: dos ajustes en la configuración (interruptor de
-- todos los negocios y tope por negocio y día), la empresa y la sede de cada
-- conversación del panel, el origen y el tipo de cada acción guardada (con
-- quién la confirmó y de qué empresa es) y el interruptor por negocio (sin
-- fila = encendido). La cita de asistente_reservas pasa a ser opcional: un
-- alta de cliente, una cancelación o un cambio del panel no crean cita. Al
-- final, las reservas de la app que ya había reciben la empresa de su sede.
--
-- Las claves foráneas bloquean un momento users, empresas y sedes. Se aplica
-- con scripts/aplicar-migraciones-pendientes.sh, que no espera más de 5 s a
-- que otra conexión suelte una tabla (lock_timeout): si no la suelta, se
-- deshace entera y se puede repetir más tarde.

-- AlterTable
ALTER TABLE "asistente_bookmy_config" ADD COLUMN     "activo_negocios" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "tope_negocio_dia" INTEGER NOT NULL DEFAULT 300;

-- AlterTable
ALTER TABLE "asistente_conversaciones" ADD COLUMN     "empresa_id" INTEGER,
ADD COLUMN     "sede_id" INTEGER;

-- AlterTable
ALTER TABLE "asistente_reservas" ADD COLUMN     "creada_por_id" INTEGER,
ADD COLUMN     "empresa_id" INTEGER,
ADD COLUMN     "origen" VARCHAR(12) NOT NULL DEFAULT 'APP',
ADD COLUMN     "tipo" VARCHAR(16) NOT NULL DEFAULT 'RESERVA',
ALTER COLUMN "appointment_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "asistente_negocios" (
    "empresa_id" INTEGER NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "actualizado_por_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asistente_negocios_pkey" PRIMARY KEY ("empresa_id")
);

-- CreateIndex
CREATE INDEX "asistente_conversaciones_empresa_id_updated_at_idx" ON "asistente_conversaciones"("empresa_id", "updated_at");

-- CreateIndex
CREATE INDEX "asistente_reservas_empresa_id_created_at_idx" ON "asistente_reservas"("empresa_id", "created_at");

-- AddForeignKey
ALTER TABLE "asistente_conversaciones" ADD CONSTRAINT "asistente_conversaciones_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asistente_conversaciones" ADD CONSTRAINT "asistente_conversaciones_sede_id_fkey" FOREIGN KEY ("sede_id") REFERENCES "sedes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asistente_reservas" ADD CONSTRAINT "asistente_reservas_creada_por_id_fkey" FOREIGN KEY ("creada_por_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asistente_reservas" ADD CONSTRAINT "asistente_reservas_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asistente_negocios" ADD CONSTRAINT "asistente_negocios_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asistente_negocios" ADD CONSTRAINT "asistente_negocios_actualizado_por_id_fkey" FOREIGN KEY ("actualizado_por_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Las reservas que ya trajo el asistente de la app: la empresa de la sede de
-- su cita. Las nuevas ya la guardan al reservar.
UPDATE "asistente_reservas" AS ar
SET "empresa_id" = s."empresaId"
FROM "Appointment" AS a
JOIN "sedes" AS s ON s."id" = a."sedeId"
WHERE ar."appointment_id" = a."id"
  AND ar."empresa_id" IS NULL;
