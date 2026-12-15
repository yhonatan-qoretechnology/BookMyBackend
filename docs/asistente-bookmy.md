# Asistente Bookmy

Chatbot de la app para los **clientes** (rol `CLIENT`). Busca servicios de
cualquier sector (belleza, barbería, salud, veterinaria, reformas, hoteles…),
ofrece **huecos reales** de la agenda, sugiere **un extra** según el historial y
**reserva** con confirmación expresa. También consulta y cancela citas.

- Viene **apagado** para cada usuario: lo **activa** desde la app, en Ajustes o
  en el propio chat (`PUT /asistente-bookmy/preferencia`). Para que venga
  encendido, cambia `ACTIVO_POR_DEFECTO` en `servicios/config.service.ts`.
- El **superadmin** lo gobierna desde el panel: interruptor general, saludo,
  botones de arranque, topes, modelo y conversaciones. Y lo prueba allí en
  **modo prueba**.
- Los demás roles (negocio, sede, empleado) **no** pueden usarlo (ver
  [Quién puede usarlo](#quién-puede-usarlo)).
- Código: `src/asistente-bookmy/`. Tablas: migración `20261123200000_asistente_bookmy`.

## Cómo funciona

```
App ──POST /chat { texto }──▶ AsistenteBookmyService
                                 │  nota de contexto (hora, perfil, memoria del chat)
                                 ▼
                         Modelo (Anthropic u OpenAI, los mismos proveedores
                                 │          que el asistente de voz)
                                 ▼  pide herramientas
                         HerramientasService ── se ejecutan EN EL BACKEND,
                                 │                con la sesión del usuario
                                 ▼
App ◀── { texto, tarjetas } ── respuesta final
```

A diferencia del asistente de voz (`src/assistant`), aquí **la app no ejecuta
nada**: manda texto y pinta la respuesta. Las tarjetas salen de los datos reales
de cada herramienta, no del texto del modelo: la hora y el precio que ve el
cliente son siempre los buenos.

Las instrucciones (`asistente-bookmy.prompt.ts`) presentan Bookmy como
**multisector**, como el asistente de voz: el modelo no puede rechazar una
petición por ser de otro sector y, si no encuentra nada, vuelve a buscar con la
palabra clave o un sinónimo antes de decir que no hay. Al final llevan las
**categorías reales** de la base de datos (en español), que se leen cada
10 minutos: una categoría nueva aparece sola.

### Herramientas

| Herramienta | Qué hace |
|---|---|
| `buscar_servicios` | Servicio + negocio, con precio, duración y distancia. |
| `ver_sede` | Ficha y carta de servicios de un negocio. |
| `mi_historial` | Visitas, últimos servicios y profesionales, próximas citas. |
| `buscar_huecos` | Huecos libres reales (opcionalmente con el extra seguido). |
| `sugerir_extra` | Un extra con sentido: historial, «se suele reservar junto» o misma categoría. |
| `preparar_reserva` | Vuelve a comprobar el hueco y enseña el resumen con el total. **No reserva.** |
| `confirmar` | Ejecuta la propuesta. Solo si se enseñó en un turno anterior o si el usuario pulsó **Confirmar**. |
| `mis_citas` / `preparar_cancelacion` | Consultar y cancelar (también en dos pasos). |
| `abrir_en_app` | Botón para seguir en una pantalla de la app (p. ej. pagar con tarjeta). |

### Huecos reales

`logica/huecos.ts` repite, regla por regla, lo que valida
`AppointmentService.create()`: horario de la sede (tabla o JSON), festivos,
cierres totales y parciales, disponibilidad del profesional, solapes con sus
citas y el **tiempo adicional** de cada servicio. Así el asistente solo ofrece
horas que luego se pueden reservar. Todo se calcula en la **zona horaria de la
sede** (Madrid, Canarias, Bogotá…).

### Reservas

- Pasan por `AppointmentService.create()` con la sesión del cliente: mismas
  validaciones, mismo cobro y mismo aviso al negocio que una reserva hecha a mano.
- Se pagan **en el local** (`CASH`). Para pagar con tarjeta, el asistente pone un
  botón que abre la pantalla de reserva de la app con todo preseleccionado.
- El extra se reserva como una **segunda cita** con el mismo profesional, justo
  después del servicio y su tiempo adicional.
- Cada cita queda en `asistente_reservas` con su **recordatorio**: 24 h antes (o
  2 h antes si la cita es antes). Lo manda un cron cada 5 minutos como
  notificación de la app y por correo.
- Antes de enviar un recordatorio, el cron lo **reclama**: lo pasa de
  `PENDIENTE` a `ENVIADO` con un `updateMany` condicional y solo lo envía si
  ha cambiado una fila. Con dos servidores (o dos pasadas a la vez) sale una
  sola vez.
- Lo que cuenta como enviado es el **aviso en la app**
  (`NotificationService.notificarUsuario`, que avisa si no se pudo guardar).
  Si no se puede guardar, el recordatorio vuelve a `PENDIENTE` y se reintenta
  a los **10 minutos** (se aplaza `recordatorioPara`, así no ocupa el lote de
  cada pasada). Si la cita ya ha empezado o no sigue en pie, queda `OMITIDO`.
- El **correo** va después y es best-effort: si falla, queda en el log y no se
  reintenta, para no repetir el aviso de la app.
- Si el proceso muere justo mientras envía, queda `ENVIADO`: puede faltar un
  recordatorio, pero nunca llega dos veces.

### Quién puede usarlo

| Rol | Qué pasa |
|---|---|
| `CLIENT` | Lo usa de verdad, si está encendido para la plataforma y para él. |
| `SUPER_ADMIN` | **Modo prueba** (canal `PRUEBA`), también con el asistente apagado. Su tope diario por usuario cuenta igual. |
| `COMPANY_ADMIN`, `BRANCH_ADMIN`, `EMPLOYEE` | `GET /estado` responde `disponible: false`, `activo: false` y `motivo: "solo_clientes"`. El resto de rutas de la app responde `403` «El Asistente Bookmy es solo para los clientes de la app.» (en inglés si la cuenta está en inglés), sin llamar a la IA ni escribir nada. |

### Modo prueba

El superadmin (desde el panel) habla en **modo prueba**: el asistente hace todo
igual, pero **no crea ni cancela citas de verdad**. El modo prueba funciona
aunque el asistente esté apagado para la plataforma.

### Un turno a la vez

Cada conversación responde **un mensaje a la vez**. El turno se reclama con un
cerrojo optimista: solo gana quien leyó los `turnos` y el `contexto` que siguen
guardados, y deja una marca con caducidad (`enCurso`, 2 minutos) en el
`contexto`. Si llega otro mensaje de la misma conversación mientras tanto (por
ejemplo, un doble toque en **Confirmar**), recibe **`409`** con «Todavía estoy
con tu mensaje anterior. Espera un momento y vuelve a intentarlo.» (en inglés
si el usuario habla en inglés). La app **nunca lo reenvía sola**: el usuario lo
vuelve a intentar.

- Si el turno falla a mitad, se suelta: solo se quita la marca de lo que ya
  estaba guardado. Lo que el turno cambió y nadie llegó a ver (por ejemplo, una
  propuesta nueva) se descarta, así nada se confirma sin que el usuario haya
  visto su resumen. Si el proceso muere, la marca caduca sola y la conversación
  no se queda bloqueada.
- `confirmar` **gasta y guarda** la propuesta **antes** de reservar o cancelar:
  la misma referencia no se ejecuta dos veces, aunque el turno se corte
  después. Si no se puede guardar, no se ejecuta.
- Un turno que se pasa de su marca ya no puede escribir en cuanto otro reclama
  la conversación, y el que reclama nunca pisa con una copia vieja lo que el
  anterior guardó (por ejemplo, una propuesta ya gastada): si el `contexto`
  cambió desde que lo leyó, recibe `409`.

### Tiempo de un turno

Pasados **45 s** desde que llegó el mensaje, el turno no empieza otra llamada
al modelo: cierra con **todas** las tarjetas que ya tiene y un texto fijo (en
español o en inglés) que encaja con lo que pasó:

- Con una reserva o cancelación hecha, primero lo dice: «¡Hecho! Tu reserva
  está confirmada. Si falta algo, escríbeme y sigo.». Nunca un texto que suene
  a fallo encima de una reserva hecha.
- Si el **Confirmar** del botón no salió: «No he podido hacer la reserva.
  Escríbeme y te busco otra hora.» (o «No he podido cancelar la cita…»).
- Si no: «Esto me está llevando demasiado tiempo, así que paro aquí. Si falta
  algo, escríbeme y sigo.».

Una reserva hecha (`confirmada`) nunca se pierde. Con la última llamada (hasta
30 s) y sus herramientas, el peor caso ronda los **90 s**; la app espera hasta
**100 s**.

## Endpoints

Todos exigen sesión (`Authorization: Bearer <token>`).

| Método | Ruta | Para qué |
|---|---|---|
| `GET` | `/asistente-bookmy/estado` | ¿Se enseña? `disponible` (plataforma + proveedor) y `activo` (el del usuario). Trae `nombre`, `saludo`, `sugerencias` y `motivo`: `apagado`, `sin_proveedor`, `solo_clientes` o `null`. |
| `PUT` | `/asistente-bookmy/preferencia` | `{ "activo": true }` — el interruptor de la app. |
| `GET` | `/asistente-bookmy/conversacion` | Conversación abierta (últimos 60 mensajes con tarjetas). |
| `POST` | `/asistente-bookmy/conversacion/nueva` | Empezar de cero (botón ↻). |
| `POST` | `/asistente-bookmy/chat` | Mandar un mensaje. |
| `GET/PUT` | `/asistente-bookmy/admin/config` | Superadmin: configuración. |
| `GET` | `/asistente-bookmy/admin/resumen?dias=7` | Superadmin: uso, reservas, tokens, serie diaria. |
| `GET` | `/asistente-bookmy/admin/conversaciones` | Superadmin: listado (`pagina`, `limite`, `canal`, `q`). |
| `GET` | `/asistente-bookmy/admin/conversaciones/:id` | Superadmin: una conversación con tarjetas y herramientas. |

### `POST /asistente-bookmy/chat`

```json
{
  "texto": "A las 16:30 con Andrea",
  "conversacionId": "9b1c…",
  "accion": { "tipo": "elegir_hueco", "ref": "h1" },
  "ubicacion": { "lat": 36.72, "lng": -4.42 }
}
```

- `texto` (obligatorio, máx. 1000): lo que se ve en el chat como mensaje del usuario.
- `conversacionId`: el de la respuesta anterior. Sin él, empieza otra conversación.
- `accion`: lo que tocó en una tarjeta. Tipos: `elegir_hueco` (`ref` h…),
  `elegir_opcion` (`ref` o…), `aceptar_extra` (`servicioId`), `rechazar_extra`,
  `confirmar` (`ref` p…), `cancelar_cita` (`ref` c…).
- `ubicacion`: opcional; ordena los negocios por cercanía.

Respuesta:

```json
{
  "conversacionId": "9b1c…",
  "mensaje": {
    "id": 128,
    "rol": "assistant",
    "texto": "¡Hecho! La última vez te encantó el tratamiento de parafina. ¿Te lo añado por 8 €?",
    "tarjetas": [
      { "tipo": "extra", "servicioId": 41, "servicio": "Tratamiento de parafina", "precio": "+8 €",
        "duracion": "20 min", "motivo": "historial", "etiqueta": "Sugerencia según tu historial" }
    ],
    "createdAt": "2026-11-23T20:31:05.000Z"
  },
  "modoPrueba": false,
  "restantesHoy": 74
}
```

Errores: `403` asistente apagado (plataforma o usuario) o el rol no es
`CLIENT` ni `SUPER_ADMIN` · `409` aún se está respondiendo el mensaje anterior
de esa conversación (no reenviar solo; el mensaje va en el idioma del usuario)
· `429` más de 12 mensajes por minuto (trae `retryAfterSeconds`) · `400`
validación. Un turno puede tardar hasta unos 90 s.

### Tarjetas

| `tipo` | Qué pinta la app | Botones → lo que manda |
|---|---|---|
| `cliente` | Etiqueta «Cliente habitual · 14 visitas» | — |
| `opciones` | Lista de servicio + negocio | Tocar una → `elegir_opcion` |
| `sede` | Ficha del negocio y algunos servicios | — |
| `huecos` | Chips de hora | Tocar uno → `elegir_hueco` |
| `extra` | «Sugerencia según tu historial» | Sí → `aceptar_extra` · No → `rechazar_extra` |
| `resumen` | Resumen con total y forma de pago | **Confirmar** → `confirmar` · Cambiar → texto |
| `confirmada` | Reserva hecha (o simulada en prueba) | — |
| `citas` | Próximas citas | Cancelar → `cancelar_cita` |
| `cancelacion` / `cancelada` | Cancelación pendiente / hecha | Sí → `confirmar` |
| `accion` | Botón a una pantalla de la app | Abre `pantalla` con `params` |
| `aviso` | Texto informativo | — |

Pantallas de `accion`: `reserva` (`sedeId`, `servicioId`, opcional
`profesionalId`, `fecha` YYYY-MM-DD, `hora` HH:mm), `sede`, `mis_reservas`,
`perfil`, `notificaciones`, `metodos_pago`.

## Configuración del panel

`PUT /asistente-bookmy/admin/config` (todo opcional):

| Campo | Límites |
|---|---|
| `topeUsuarioDia` | De 1 a 1000. |
| `topeDiario` | De 1 a 1.000.000. |
| `diasRetencion` | De 7 a 3650. El borrado de cada noche nunca usa menos de 7, aunque la fila tenga otro valor. |
| `modelo` | `null` o vacío = el modelo por defecto. Si no, el id del modelo, recortado: empieza por letra o número y sigue con letras, números o `. _ : / -` (sin espacios, 80 caracteres como mucho). |

El modelo que se usa: el del panel; si no hay, `ASISTENTE_BOOKMY_MODEL`; si
tampoco, el del proveedor (`ANTHROPIC_MODEL` / `OPENAI_MODEL`).

## Puesta en marcha

1. Variables de entorno (ver `.env.example`): **una** clave de IA
   (`ANTHROPIC_API_KEY` u `OPENAI_API_KEY`) y, si hay las dos, `LLM_PROVIDER`.
   Opcional: `ASISTENTE_BOOKMY_MODEL`. Ojo: `LLM_PROVIDER` también lo usa el
   asistente de voz; si lo cambias, cambian los dos.
2. Migración `20261123200000_asistente_bookmy`, **a mano**, antes de desplegar
   el código. **No** ejecutes `npx prisma migrate deploy` ni
   `npm run start:prod:migrated` desde una máquina cuyo `.env` apunte a
   producción: la CLI de Prisma lee `DATABASE_URL` de `.env`, y el historial de
   producción (`_prisma_migrations`) tiene migraciones que no están en este
   repo, así que `migrate deploy` no sirve allí. En producción:
   1. Haz una copia de seguridad de la base de datos.
   2. Ejecuta `prisma/migrations/20261123200000_asistente_bookmy/migration.sql`
      en una sola transacción, con la URL de esa base escrita a mano (por
      ejemplo, `psql "<url>" -v ON_ERROR_STOP=1 --single-transaction -f migration.sql`).
   3. Apúntala en `_prisma_migrations`: una fila con `id` = un UUID nuevo,
      `migration_name` = `20261123200000_asistente_bookmy`, `checksum` = el
      SHA-256 (en hexadecimal) de `migration.sql`, `applied_steps_count` = 1 y
      `started_at` y `finished_at` = ahora.

   En una base local o de desarrollo, lo mismo con `psql`. Usa `migrate deploy`
   solo si esa base tiene su historial completo, y siempre con
   `DATABASE_URL=…` en la misma línea.
3. Para la plataforma, el asistente nace **encendido**. Se apaga desde el
   panel (Asistente Bookmy → Configuración) o desde la base de datos
   (`asistente_bookmy_config.activo`). Para cada usuario nace **apagado** hasta
   que lo activa en la app.
4. La fila de configuración que crea la migración trae un saludo y dos botones
   de arranque pensados para belleza («qué te apetece hacerte», uñas, corte de
   pelo). Cámbialos desde el panel para que hablen de todos los sectores. Si
   la fila no tiene botones, se usan los de `SUGERENCIAS_POR_DEFECTO`
   (`servicios/config.service.ts`), que ya son de varios sectores.

## Gasto y privacidad

- Topes: 12 mensajes/minuto por usuario, `topeUsuarioDia` (80) y `topeDiario`
  (5000) para toda la plataforma. Pasado el tope, contesta sin llamar al modelo.
  El tope por usuario cuenta también al superadmin en modo prueba; el de la
  plataforma solo cuenta el canal `APP`.
- Los topes diarios vuelven a cero a **medianoche UTC**: en España, a la 1:00
  (2:00 en verano); en Colombia, a las 19:00 del día anterior.
- Instrucciones y herramientas se cachean en Anthropic (prompt caching): cada
  turno paga sobre todo lo nuevo.
- Las conversaciones se borran solas a los `diasRetencion` días (90; nunca
  menos de 7).
- El superadmin puede leer las conversaciones: conviene mencionarlo en la
  política de privacidad de la app.

## Pruebas

`npm test -- asistente-bookmy` corre los specs de la lógica de huecos, horarios,
extra, formato, la confirmación en dos pasos, el ciclo modelo ↔ herramientas,
quién puede usarlo, un turno a la vez (`409`, una sola cita con dos
**Confirmar**, nada que confirmar que el usuario no viera si el turno falla),
el tiempo del turno, los recordatorios (con el servicio de notificaciones de
verdad), las instrucciones y los límites de la configuración. Todo con dobles
en memoria: no tocan la base de datos.
