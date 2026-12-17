/* ============================================================
   Herramientas del Asistente Bookmy
   ------------------------------------------------------------
   A diferencia del asistente de voz (src/assistant), aquí las
   herramientas las ejecuta el BACKEND con la sesión del usuario
   (HerramientasService). La app solo manda el texto y pinta la
   respuesta con sus tarjetas.

   Escribir es siempre en dos pasos: preparar_reserva y
   preparar_cancelacion dejan una propuesta; confirmar la ejecuta
   solo si se enseñó en un turno anterior (o si el usuario pulsó
   el botón Confirmar de la tarjeta).
============================================================ */
import { AssistantToolDefinition } from '../assistant/assistant-tools';

const SIN_HUECO = 'Solo si no hay hueco ni propuesta.';

export const HERRAMIENTAS_ASISTENTE: AssistantToolDefinition[] = [
  {
    name: 'buscar_servicios',
    description:
      'Busca dónde reservar un servicio de CUALQUIER sector: devuelve hasta 6 opciones (servicio + negocio) con precio, duración, dirección y distancia si se conoce la ubicación. Úsala cuando la persona dice qué quiere ("corte de barba", "veterinario", "reforma de cocina", "hotel", "dentista", "yoga", "manicura") o nombra un negocio. Si no hay resultados, prueba con la palabra clave principal o con otra palabra (sinónimo o más general) antes de decir que no hay.',
    parameters: {
      type: 'object',
      properties: {
        texto: {
          type: 'string',
          description:
            'Lo que busca, en pocas palabras: el servicio («corte de pelo») o el nombre del negocio tal y como lo dijo, con sus mayúsculas («Demo Playa»). Un tipo de negocio, en minúsculas («barbería»).',
        },
        ciudad: {
          type: 'string',
          description:
            'Solo una ciudad o zona de verdad, si la ha dicho («Málaga»). Nunca el nombre de un negocio: ese va en texto. Opcional.',
        },
      },
      required: ['texto'],
    },
  },
  {
    name: 'ver_sede',
    description:
      'Ficha de un negocio (sede): dirección, teléfono, valoración, horario de la semana y su carta de servicios con precios. Úsala cuando ya se sabe el negocio y hace falta ver qué ofrece, y SIEMPRE que pregunte su horario, su dirección o su teléfono (si no tienes su sede_id, búscalo antes por su nombre con buscar_servicios). Si la persona lo nombró, pasa ese nombre: si no es esa sede, te lo dirá (entonces búscalo con buscar_servicios).',
    parameters: {
      type: 'object',
      properties: {
        sede_id: { type: 'number' },
        nombre: {
          type: 'string',
          description:
            'El negocio tal y como lo dijo la persona, si lo dijo (opcional).',
        },
      },
      required: ['sede_id'],
    },
  },
  {
    name: 'mi_historial',
    description:
      'Historial del usuario: visitas, sus últimos servicios y profesionales, y sus próximas citas. Úsala para "lo de siempre", "repite mi último servicio" o para personalizar la propuesta. Puede filtrarse por sede.',
    parameters: {
      type: 'object',
      properties: { sede_id: { type: 'number', description: 'Opcional: solo lo de esta sede.' } },
    },
  },
  {
    name: 'buscar_huecos',
    description:
      'Huecos reales libres para un servicio en una sede, ya validados contra el horario, festivos, cierres, la disponibilidad de cada profesional y sus citas. Devuelve pocas horas (referencias h1, h2…) del primer día con hueco desde la fecha pedida. Si la persona quiere un extra, pásalo en extra_servicio_id para buscar huecos donde quepan los dos seguidos.',
    parameters: {
      type: 'object',
      properties: {
        sede_id: { type: 'number' },
        servicio_id: { type: 'number' },
        fecha: {
          type: 'string',
          description:
            'Día a buscar (hora del negocio), el que pidió la persona: YYYY-MM-DD, «hoy», «mañana», «pasado mañana» o un día de la semana («viernes», «Friday»). «Por la mañana» o «por la tarde» no son el día (van en franja). Por defecto, hoy.',
        },
        solo_ese_dia: { type: 'boolean', description: 'true si solo le vale esa fecha. Por defecto se buscan los días siguientes si ese día no hay hueco.' },
        hora_preferida: { type: 'string', description: 'HH:mm si ha dicho una hora ("hacia las 5" → 17:00).' },
        franja: { type: 'string', enum: ['manana', 'tarde', 'noche'], description: 'Si ha dicho mañana, tarde o noche.' },
        profesional_id: { type: 'number', description: 'Solo si ha pedido un profesional concreto.' },
        extra_servicio_id: { type: 'number', description: 'Servicio extra que va justo después, con el mismo profesional.' },
        duracion: { type: 'number', description: 'Minutos, solo si el servicio tiene varias tarifas por duración.' },
      },
      required: ['sede_id', 'servicio_id'],
    },
  },
  {
    name: 'sugerir_extra',
    description:
      'Propone UN extra para la hora elegida: algo que ese profesional hace en esa sede y cabe justo después, según el historial del usuario o lo que se suele combinar. Devuelve nada si no hay uno bueno (y por qué). Úsala una vez, después de que elija hora y antes de preparar la reserva, con el hueco elegido. Si la persona pide añadir algo concreto ("y un corte justo después"), pásalo en pedido: te dice si cabe (con su tarjeta) o si se reserva aparte.',
    parameters: {
      type: 'object',
      properties: {
        hueco: {
          type: 'string',
          description:
            'El hueco elegido (h1, h2…). Sin él se usa la propuesta pendiente.',
        },
        pedido: {
          type: 'string',
          description:
            'Solo si pidió añadir algo: el servicio tal y como lo dijo ("corte de pelo").',
        },
        sede_id: { type: 'number', description: SIN_HUECO },
        servicio_id: { type: 'number', description: SIN_HUECO },
        profesional_id: { type: 'number', description: SIN_HUECO },
      },
    },
  },
  {
    name: 'preparar_reserva',
    description:
      'Prepara la reserva de un hueco enseñado (h1, h2…) y enseña el resumen con el total para que la persona confirme. No reserva nada todavía. Si acepta un extra, pásalo en extra_servicio_id: se comprueba que cabe justo después con el mismo profesional.',
    parameters: {
      type: 'object',
      properties: {
        hueco: { type: 'string', description: 'Referencia del hueco elegido, por ejemplo "h2".' },
        extra_servicio_id: { type: 'number' },
        notas: { type: 'string', description: 'Algo que el negocio deba saber (opcional, breve).' },
      },
      required: ['hueco'],
    },
  },
  {
    name: 'confirmar',
    description:
      'Ejecuta una propuesta pendiente (reserva o cancelación) cuando la persona la ha confirmado de forma expresa en su último mensaje ("sí", "confírmala", "dale"). Solo funciona si la propuesta se enseñó en un mensaje anterior.',
    parameters: {
      type: 'object',
      properties: { propuesta: { type: 'string', description: 'Referencia, por ejemplo "p4".' } },
      required: ['propuesta'],
    },
  },
  {
    name: 'mis_citas',
    description:
      'Próximas citas del usuario (referencias c1, c2…). Úsala siempre que pregunte por sus citas (cuándo es la próxima, cuáles tiene) y antes de cancelar o cambiar una.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'preparar_cancelacion',
    description:
      'Prepara la cancelación de una de sus próximas citas (c1, c2… de mis_citas) y enseña cuál es para que confirme. No cancela todavía.',
    parameters: {
      type: 'object',
      properties: { cita: { type: 'string', description: 'Referencia, por ejemplo "c1".' } },
      required: ['cita'],
    },
  },
  {
    name: 'abrir_en_app',
    description:
      'Pone un botón en la app para abrir una pantalla: no abre nada ni cambia ninguna reserva (la persona lo pulsa y sigue allí). Pantallas: "reserva" (para pagar con tarjeta o terminar allí: si ya hay un hueco elegido o una propuesta, pasa el hueco: el botón lleva sus datos y no otros ids; si no, sede_id y servicio_id y, si los hay, profesional_id, fecha y hora, que se comprueban), "sede" (ficha del negocio, con sede_id), "mis_reservas", "perfil", "notificaciones" o "metodos_pago".',
    parameters: {
      type: 'object',
      properties: {
        pantalla: { type: 'string', enum: ['reserva', 'sede', 'mis_reservas', 'perfil', 'notificaciones', 'metodos_pago'] },
        hueco: {
          type: 'string',
          description:
            'Solo en "reserva": el hueco elegido (h1, h2…), si lo hay.',
        },
        sede_id: { type: 'number' },
        servicio_id: { type: 'number' },
        profesional_id: { type: 'number' },
        fecha: { type: 'string', description: 'YYYY-MM-DD' },
        hora: { type: 'string', description: 'HH:mm' },
        texto_boton: {
          type: 'string',
          description:
            'Texto corto del botón, con lo que abre: por ejemplo "Pagar con tarjeta" o "Ver mis reservas". Nunca un cambio («Cambiar cita a las 12»): el botón no cambia nada.',
        },
      },
      required: ['pantalla'],
    },
  },
];

export const NOMBRES_HERRAMIENTAS = HERRAMIENTAS_ASISTENTE.map((h) => h.name);
