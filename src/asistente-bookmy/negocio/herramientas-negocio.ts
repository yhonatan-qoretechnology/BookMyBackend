/* ============================================================
   Herramientas del asistente del negocio (panel)
   ------------------------------------------------------------
   Lista propia: la de la app (asistente-bookmy.herramientas.ts)
   no cambia. Las ejecuta el backend con la sesión del dueño o del
   admin de sede (HerramientasNegocioService), siempre dentro de su
   alcance. Cambiar algo es siempre en dos pasos: preparar_… deja
   una propuesta con su tarjeta y confirmar la ejecuta solo con el
   botón Confirmar o con un «sí» claro en un mensaje posterior.

   Al modelo le llegan referencias (k cliente, h hueco, c cita,
   p propuesta) y los ids de sedes, servicios y profesionales.
   Nunca ids de clientes ni de citas, ni contactos completos.
============================================================ */
import { AssistantToolDefinition } from '../../assistant/assistant-tools';

export const HERRAMIENTAS_NEGOCIO: AssistantToolDefinition[] = [
  {
    name: 'ver_negocio',
    description:
      'Las sedes del negocio de quien escribe (id, nombre, dirección y horario de la semana) y sus profesionales (id, nombre, sede y cuántos servicios hacen). Úsala para saber qué sedes y qué profesionales hay, o el horario de una sede.',
    parameters: {
      type: 'object',
      properties: {
        sede_id: {
          type: 'number',
          description: 'Solo esa sede (opcional).',
        },
      },
    },
  },
  {
    name: 'buscar_servicio',
    description:
      'Servicios que se pueden reservar en las sedes del negocio y que encajan con lo que dijo («corte», «manicura»): servicio_id, nombre, sede, duración, precio y qué profesionales lo hacen.',
    parameters: {
      type: 'object',
      properties: {
        texto: {
          type: 'string',
          description: 'El servicio en pocas palabras, como lo dijo.',
        },
        sede_id: {
          type: 'number',
          description: 'Solo en esa sede (opcional).',
        },
      },
      required: ['texto'],
    },
  },
  {
    name: 'buscar_cliente',
    description:
      'Busca un cliente del negocio por su nombre, su email o su teléfono (vale un trozo). Con un email completo o un teléfono completo también encuentra a quien aún no es cliente del negocio. Devuelve cada cliente con su referencia (k1…), su nombre y su contacto enmascarado. Úsala SIEMPRE antes de reservar para alguien.',
    parameters: {
      type: 'object',
      properties: {
        texto: {
          type: 'string',
          description:
            'Nombre, email o teléfono del cliente, tal y como lo dijo.',
        },
      },
      required: ['texto'],
    },
  },
  {
    name: 'preparar_alta_cliente',
    description:
      'Prepara el alta de un cliente nuevo (tarjeta con Confirmar). Hacen falta su nombre, su teléfono y su email: si falta alguno, pídeselo antes. Si ya existe alguien con ese email o ese teléfono, no prepara nada y te lo devuelve como cliente encontrado. NO llames a confirmar en la misma respuesta.',
    parameters: {
      type: 'object',
      properties: {
        nombre: {
          type: 'string',
          description: 'Nombre y apellidos (50 caracteres como mucho).',
        },
        telefono: { type: 'string', description: 'Teléfono completo.' },
        email: { type: 'string', description: 'Email completo.' },
      },
      required: ['nombre', 'telefono', 'email'],
    },
  },
  {
    name: 'buscar_huecos',
    description:
      'Horas libres reales de la agenda para un servicio en una sede, desde ahora mismo. Devuelve huecos con su referencia (h1…) y lo que se buscó de verdad (días, profesional y hora). Para MOVER una cita, pasa su cita_ref (c1…): entonces solo sobran sede_id y servicio_id (salen de la cita, con su duración); la fecha, la hora_preferida y el profesional_id que pida se pasan igual que en cualquier búsqueda. Mientras haya una cita pendiente de mover, una búsqueda sin cita_ref se hace para moverla; para una reserva nueva, pasa reserva_nueva: true. Si te pide mover una cita, búscala antes en la agenda y pasa su cita_ref: unos huecos sin cita_ref son de una reserva nueva y nunca se presentan como para moverla. Usa los servicio_id y profesional_id que ya salieron (buscar_servicio, ver_negocio o la nota de contexto): nunca los inventes.',
    parameters: {
      type: 'object',
      properties: {
        sede_id: {
          type: 'number',
          description: 'La sede (obligatoria salvo con cita_ref).',
        },
        servicio_id: {
          type: 'number',
          description: 'El servicio (obligatorio salvo con cita_ref).',
        },
        profesional_id: {
          type: 'number',
          description:
            'Solo con ese profesional (opcional; también al mover, si pide otro profesional).',
        },
        fecha: {
          type: 'string',
          description:
            'YYYY-MM-DD, «hoy», «mañana» o un día de la semana (también al mover: el día al que la quiere llevar). Sin ella, desde hoy.',
        },
        hora_preferida: {
          type: 'string',
          description: 'HH:mm, si dijo una hora (opcional).',
        },
        franja: {
          type: 'string',
          enum: ['manana', 'tarde', 'noche'],
          description:
            'Si dijo mañana, tarde o noche (opcional). «Por la mañana» es la franja, no el día.',
        },
        solo_ese_dia: {
          type: 'boolean',
          description:
            'true si solo le vale esa fecha. Si no, se miran los días siguientes cuando ese día no hay hueco.',
        },
        cita_ref: {
          type: 'string',
          description:
            'La cita que se quiere mover (c1…), de la agenda. Solo para mover.',
        },
        reserva_nueva: {
          type: 'boolean',
          description:
            'true si es para una reserva nueva aunque haya una cita pendiente de mover (deja de moverla). Nunca junto a cita_ref.',
        },
      },
    },
  },
  {
    name: 'agenda',
    description:
      'Las citas del negocio: por defecto las de hoy, en la hora de la sede; con cliente_ref y sin fecha, las de los próximos 14 días. Hasta 14 días y 40 citas. Sin las canceladas salvo que se pidan. Devuelve cada cita con su referencia (c1…), hora, servicio, profesional, cliente, estado y si aún se puede cambiar, y qué se miró (sedes, fechas y profesional). Sin sede_id mira todas sus sedes. Pasa cliente_ref y sede_id solo si ESTE mensaje nombra a ese cliente o a esa sede: «¿qué citas hay mañana?» es la agenda de todos, aunque antes se hablara de un cliente. Si el resultado miró a otro cliente que el que nombra, vuelve a llamarla con el cliente_ref bueno. Úsala para ver la agenda y SIEMPRE antes de cancelar o mover una cita.',
    parameters: {
      type: 'object',
      properties: {
        fecha: {
          type: 'string',
          description:
            'Primer día: YYYY-MM-DD, «hoy», «mañana» o un día de la semana. Sin ella, hoy.',
        },
        hasta: {
          type: 'string',
          description: 'Último día (opcional; 14 días como mucho).',
        },
        sede_id: {
          type: 'number',
          description:
            'Solo esa sede (opcional): solo si este mensaje la nombra.',
        },
        profesional_id: {
          type: 'number',
          description: 'Solo ese profesional (opcional).',
        },
        cliente_ref: {
          type: 'string',
          description:
            'Solo las de ese cliente (k1…), de buscar_cliente: solo si este mensaje lo nombra o pregunta por sus citas.',
        },
        incluir_canceladas: {
          type: 'boolean',
          description: 'También las canceladas (opcional).',
        },
      },
    },
  },
  {
    name: 'preparar_reserva',
    description:
      'Prepara la reserva de un hueco para un cliente (tarjeta con Confirmar; se paga en el local). Hacen falta el hueco (h1…) y el cliente (k1…). NO llames a confirmar en la misma respuesta: pregunta si lo confirma y espera su respuesta.',
    parameters: {
      type: 'object',
      properties: {
        hueco_ref: { type: 'string', description: 'El hueco elegido (h1…).' },
        cliente_ref: { type: 'string', description: 'El cliente (k1…).' },
        notas: {
          type: 'string',
          description: 'Una nota para la cita, si la dio (opcional).',
        },
      },
      required: ['hueco_ref', 'cliente_ref'],
    },
  },
  {
    name: 'preparar_cancelacion',
    description:
      'Prepara la cancelación de una cita de la agenda (tarjeta con Confirmar). Solo citas pendientes o confirmadas que aún no han empezado. NO llames a confirmar en la misma respuesta.',
    parameters: {
      type: 'object',
      properties: {
        cita_ref: { type: 'string', description: 'La cita (c1…).' },
      },
      required: ['cita_ref'],
    },
  },
  {
    name: 'preparar_cambio',
    description:
      'Prepara mover una cita a otro hueco (otro día, hora o profesional; tarjeta con Confirmar). El hueco tiene que salir de buscar_huecos con el cita_ref de ESA cita. NO llames a confirmar en la misma respuesta.',
    parameters: {
      type: 'object',
      properties: {
        cita_ref: {
          type: 'string',
          description: 'La cita que se mueve (c1…).',
        },
        hueco_ref: { type: 'string', description: 'El hueco nuevo (h1…).' },
      },
      required: ['cita_ref', 'hueco_ref'],
    },
  },
  {
    name: 'confirmar',
    description:
      'Ejecuta la propuesta pendiente (p1…): reserva, cancela, mueve o da de alta. Solo cuando quien escribe la ha confirmado de forma expresa en un mensaje POSTERIOR al que la enseñó. Nunca en la misma respuesta en la que la preparaste.',
    parameters: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'La propuesta (p1…).' },
      },
      required: ['ref'],
    },
  },
];

/** Los nombres que acepta el ejecutor del negocio: ninguno más. */
export const NOMBRES_HERRAMIENTAS_NEGOCIO: ReadonlySet<string> = new Set(
  HERRAMIENTAS_NEGOCIO.map((h) => h.name),
);
