-- Asistente Bookmy: chatbot de la app. Configuración global (la edita el
-- superadmin), si cada usuario lo tiene encendido, conversaciones, mensajes
-- y las citas que se reservan desde el chat, con su recordatorio.

CREATE TABLE "asistente_bookmy_config" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "nombre" VARCHAR(60) NOT NULL DEFAULT 'Asistente Bookmy',
    "saludo" VARCHAR(400) NOT NULL DEFAULT '¡Hola! Soy tu Asistente Bookmy. Dime qué quieres reservar y te busco hueco.',
    "sugerencias" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "indicaciones" VARCHAR(1500),
    "tope_usuario_dia" INTEGER NOT NULL DEFAULT 80,
    "tope_diario" INTEGER NOT NULL DEFAULT 5000,
    "dias_retencion" INTEGER NOT NULL DEFAULT 90,
    "modelo" VARCHAR(80),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "asistente_bookmy_config_pkey" PRIMARY KEY ("id")
);

INSERT INTO "asistente_bookmy_config" ("id", "sugerencias")
VALUES (1, ARRAY['Busca una barbería cerca', 'Busco veterinario para mi perro', '¿Cuándo es mi próxima cita?', 'Repite mi último servicio'])
ON CONFLICT ("id") DO NOTHING;

CREATE TABLE "asistente_preferencias" (
    "user_id" INTEGER NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "asistente_preferencias_pkey" PRIMARY KEY ("user_id")
);

CREATE TABLE "asistente_conversaciones" (
    "id" TEXT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "canal" VARCHAR(12) NOT NULL DEFAULT 'APP',
    "abierta" BOOLEAN NOT NULL DEFAULT true,
    "turnos" INTEGER NOT NULL DEFAULT 0,
    "reservas" INTEGER NOT NULL DEFAULT 0,
    "contexto" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "asistente_conversaciones_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "asistente_mensajes" (
    "id" SERIAL NOT NULL,
    "conversacion_id" TEXT NOT NULL,
    "rol" VARCHAR(12) NOT NULL,
    "texto" TEXT,
    "tarjetas" JSONB,
    "herramientas" JSONB,
    "modelo" VARCHAR(80),
    "tokens_entrada" INTEGER,
    "tokens_salida" INTEGER,
    "error" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "asistente_mensajes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "asistente_reservas" (
    "id" SERIAL NOT NULL,
    "appointment_id" INTEGER NOT NULL,
    "conversacion_id" TEXT,
    "user_id" INTEGER NOT NULL,
    "importe" DOUBLE PRECISION NOT NULL,
    "moneda" VARCHAR(3) NOT NULL DEFAULT 'EUR',
    "es_extra" BOOLEAN NOT NULL DEFAULT false,
    "recordatorio_para" TIMESTAMP(3),
    "recordatorio_estado" VARCHAR(12) NOT NULL DEFAULT 'PENDIENTE',
    "recordatorio_enviado_en" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "asistente_reservas_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "asistente_conversaciones_user_id_abierta_idx" ON "asistente_conversaciones"("user_id", "abierta");
CREATE INDEX "asistente_conversaciones_updated_at_idx" ON "asistente_conversaciones"("updated_at");
CREATE INDEX "asistente_mensajes_conversacion_id_id_idx" ON "asistente_mensajes"("conversacion_id", "id");
CREATE INDEX "asistente_mensajes_created_at_rol_idx" ON "asistente_mensajes"("created_at", "rol");
CREATE UNIQUE INDEX "asistente_reservas_appointment_id_key" ON "asistente_reservas"("appointment_id");
CREATE INDEX "asistente_reservas_recordatorio_estado_recordatorio_para_idx" ON "asistente_reservas"("recordatorio_estado", "recordatorio_para");
CREATE INDEX "asistente_reservas_created_at_idx" ON "asistente_reservas"("created_at");

ALTER TABLE "asistente_preferencias" ADD CONSTRAINT "asistente_preferencias_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "asistente_conversaciones" ADD CONSTRAINT "asistente_conversaciones_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "asistente_mensajes" ADD CONSTRAINT "asistente_mensajes_conversacion_id_fkey" FOREIGN KEY ("conversacion_id") REFERENCES "asistente_conversaciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "asistente_reservas" ADD CONSTRAINT "asistente_reservas_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "asistente_reservas" ADD CONSTRAINT "asistente_reservas_conversacion_id_fkey" FOREIGN KEY ("conversacion_id") REFERENCES "asistente_conversaciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;
