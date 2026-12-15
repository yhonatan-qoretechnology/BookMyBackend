# Asistente Bookmy

Chatbot de la app para **cualquier usuario**. Busca servicios, ofrece **huecos
reales** de la agenda, sugiere **un extra** según el historial y **reserva** con
confirmación expresa. También consulta y cancela citas.

- Viene **apagado** para cada usuario: lo **activa** desde la app, en Ajustes o
  en el propio chat (`PUT /asistente-bookmy/preferencia`). Para que venga
  encendido, cambia `ACTIVO_POR_DEFECTO` en `servicios/config.service.ts`.
- El **superadmin** lo gobierna desde el panel: interruptor general, saludo,
  botones de arranque, topes, modelo y conversaciones.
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

### Modo prueba

Quien no es `CLIENT` (el superadmin desde el panel) habla en **modo prueba**:
el asistente hace todo igual, pero **no crea ni cancela citas de verdad**.
El modo prueba funciona aunque el asistente esté apagado para la plataforma.

## Endpoints

Todos exigen sesión (`Authorization: Bearer <token>`).

| Método | Ruta | Para qué |
|---|---|---|
| `GET` | `/asistente-bookmy/estado` | ¿Se enseña? `disponible` (plataforma + proveedor) y `activo` (el del usuario). Trae `nombre`, `saludo` y `sugerencias`. |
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

Errores: `403` asistente apagado (plataforma o usuario) · `429` más de 12
mensajes por minuto (trae `retryAfterSeconds`) · `400` validación.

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

## Puesta en marcha

1. Variables de entorno (ver `.env.example`): **una** clave de IA
   (`ANTHROPIC_API_KEY` u `OPENAI_API_KEY`) y, si hay las dos, `LLM_PROVIDER`.
   Opcional: `ASISTENTE_BOOKMY_MODEL`.
2. Migración: `npx prisma migrate deploy` (o `npm run start:prod:migrated`).
3. Para la plataforma, el asistente nace **encendido**. Se apaga desde el
   panel (Asistente Bookmy → Configuración) o desde la base de datos
   (`asistente_bookmy_config.activo`). Para cada usuario nace **apagado** hasta
   que lo activa en la app.

## Gasto y privacidad

- Topes: 12 mensajes/minuto por usuario, `topeUsuarioDia` (80) y `topeDiario`
  (5000) para toda la plataforma. Pasado el tope, contesta sin llamar al modelo.
- Instrucciones y herramientas se cachean en Anthropic (prompt caching): cada
  turno paga sobre todo lo nuevo.
- Las conversaciones se borran solas a los `diasRetencion` días (90).
- El superadmin puede leer las conversaciones: conviene mencionarlo en la
  política de privacidad de la app.

## Pruebas

`npm test -- asistente-bookmy` corre los specs de la lógica de huecos, horarios,
extra, formato, la confirmación en dos pasos y el ciclo modelo ↔ herramientas.
