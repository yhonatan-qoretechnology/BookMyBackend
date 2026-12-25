/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. El turno los trae (agenda, actividad); estas pruebas no
   usan ni el cron ni los eventos. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('@nestjs/event-emitter', () => ({
  EventEmitter2: class {},
  OnEvent: () => () => undefined,
}));

import {
  CitaRecordada,
  ClienteRecordado,
  HuecoNegocio,
  MemoriaNegocio,
  memoriaNegocioVacia,
  VIGENCIA_MOVER_MIN,
} from './memoria-negocio';
import { prepararBoton } from './turno-negocio.service';

/* Los botones «elegir cliente» y «elegir hueco»: para quién es cada hueco
   y qué pasa con la cita que quería mover. */

const AHORA = new Date('2026-12-22T09:00:00.000Z');

const ANA: ClienteRecordado = {
  ref: 'k1',
  id: 40,
  nombre: 'Ana López',
  contacto: '…678',
  deFuera: false,
  creadoAqui: false,
};

const LUIS: ClienteRecordado = {
  ref: 'k2',
  id: 41,
  nombre: 'Luis Gil',
  contacto: '…111',
  deFuera: false,
  creadoAqui: false,
};

/** La cita 700 de Ana. */
const CITA: CitaRecordada = {
  ref: 'c7',
  id: 700,
  sedeId: 3,
  clienteId: 40,
  clienteNombre: 'Ana López',
  resumen: '23/12 10:00 · Corte · Lucía',
};

function memoria(cambios: Partial<MemoriaNegocio> = {}): MemoriaNegocio {
  return { ...memoriaNegocioVacia(), ...cambios };
}

/** Un hueco del 23/12: para mover una cita (citaId) o de reserva (para clienteId). */
function hueco(
  ref: string,
  p: { citaId?: number | null; clienteId?: number | null } = {},
): HuecoNegocio {
  return {
    ref,
    sedeId: 3,
    sede: 'Centro',
    dia: '2026-12-23',
    hora: '10:00',
    profesionalId: 21,
    profesional: 'Lucía',
    tramo: {} as HuecoNegocio['tramo'],
    citaId: p.citaId ?? null,
    clienteId: p.clienteId ?? null,
  };
}

/** Quiere mover la cita c7 desde hace un rato (le quedan `quedan` minutos). */
const moviendo = (quedan = 10): Partial<MemoriaNegocio> => ({
  citas: [CITA],
  citaAMover: 'c7',
  citaAMoverVence: {
    ref: 'c7',
    hasta: new Date(AHORA.getTime() + quedan * 60_000).toISOString(),
  },
});

beforeEach(() => {
  jest.useFakeTimers({ now: AHORA });
});
afterEach(() => {
  jest.useRealTimers();
});

describe('prepararBoton · elegir un hueco de reserva', () => {
  it('es para el cliente para el que se buscó, aunque ahora haya otro en foco', () => {
    const ctx = memoria({
      clientes: [ANA, LUIS],
      clienteFoco: 41,
      huecos: [hueco('h3', { clienteId: 40 })],
    });

    const b = prepararBoton({ tipo: 'elegir_hueco', ref: 'h3' }, ctx);

    expect(b).toEqual({
      pista: '(En pantalla: eligió el hueco h3 para Ana López)',
      herramienta: {
        nombre: 'preparar_reserva',
        args: { hueco_ref: 'h3', cliente_ref: 'k1' },
      },
    });
  });

  it('buscado sin cliente: se le pregunta para quién es (nunca el foco de otro momento)', () => {
    const ctx = memoria({
      clientes: [ANA],
      clienteFoco: 40,
      huecos: [hueco('h3')],
    });

    const b = prepararBoton({ tipo: 'elegir_hueco', ref: 'h3' }, ctx);

    /* el turno lo pregunta con un texto fijo, sin el modelo (L32) */
    expect(b).toEqual({
      pista:
        '(En pantalla: eligió el hueco h3. Aún no hay cliente elegido para ese hueco: pregunta para quién es)',
      herramienta: null,
      paraQuien: ctx.huecos[0],
    });
  });

  it('mientras quiere mover una cita, no se convierte en una reserva sin decirlo: se le pregunta', () => {
    const ctx = memoria({
      clientes: [ANA],
      clienteFoco: 40,
      huecos: [hueco('h3', { clienteId: 40 })],
      ...moviendo(),
    });

    const b = prepararBoton({ tipo: 'elegir_hueco', ref: 'h3' }, ctx);

    expect(b.herramienta).toBeNull();
    expect(b.pista).toBe(
      '(En pantalla: eligió el hueco h3, que es de una búsqueda para una reserva nueva, pero quería mover la cita c7. No prepares nada aún: pregúntale de tú: «¿Quieres mover esa cita o hacer una reserva nueva?». Para moverla, busca con buscar_huecos y cita_ref c7)',
    );
    /* la intención sigue: aún no ha dicho qué quiere */
    expect(ctx.citaAMover).toBe('c7');
  });

  it('la del botón Mover solo vale en su turno y en el siguiente: después, el hueco de reserva es una reserva (VD-01)', () => {
    const conTurno = (): Partial<MemoriaNegocio> => ({
      ...moviendo(),
      citaAMoverVence: {
        ref: 'c7',
        hasta: new Date(AHORA.getTime() + 10 * 60_000).toISOString(),
        turno: 4,
      },
    });
    const enElSiguiente = memoria({
      clientes: [ANA],
      clienteFoco: 40,
      huecos: [hueco('h3', { clienteId: 40 })],
      ...conTurno(),
    });
    expect(
      prepararBoton({ tipo: 'elegir_hueco', ref: 'h3' }, enElSiguiente, 5)
        .herramienta,
    ).toBeNull();

    const despues = memoria({
      clientes: [ANA],
      clienteFoco: 40,
      huecos: [hueco('h3', { clienteId: 40 })],
      ...conTurno(),
    });
    expect(
      prepararBoton({ tipo: 'elegir_hueco', ref: 'h3' }, despues, 6)
        .herramienta,
    ).toEqual({
      nombre: 'preparar_reserva',
      args: { hueco_ref: 'h3', cliente_ref: 'k1' },
    });
    expect(despues.citaAMover).toBeNull();
  });

  it('si la intención de mover ya caducó, el hueco de reserva sí es una reserva', () => {
    const ctx = memoria({
      clientes: [ANA],
      clienteFoco: 40,
      huecos: [hueco('h3', { clienteId: 40 })],
      ...moviendo(-1),
    });

    const b = prepararBoton({ tipo: 'elegir_hueco', ref: 'h3' }, ctx);

    expect(b.herramienta).toEqual({
      nombre: 'preparar_reserva',
      args: { hueco_ref: 'h3', cliente_ref: 'k1' },
    });
    expect(ctx.citaAMover).toBeNull();
  });

  it('un hueco buscado para mover la cita prepara el cambio', () => {
    const ctx = memoria({
      clientes: [ANA],
      huecos: [hueco('h8', { citaId: 700 })],
      ...moviendo(),
    });

    expect(
      prepararBoton({ tipo: 'elegir_hueco', ref: 'h8' }, ctx).herramienta,
    ).toEqual({
      nombre: 'preparar_cambio',
      args: { cita_ref: 'c7', hueco_ref: 'h8' },
    });
  });
});

describe('prepararBoton · Mover', () => {
  /** Hasta cuándo vale la intención de mover si se apunta ahora. */
  const vence = new Date(
    AHORA.getTime() + VIGENCIA_MOVER_MIN * 60_000,
  ).toISOString();

  it('volver a tocar Mover en la misma cita renueva la intención (no caduca al minuto)', () => {
    const ctx = memoria(moviendo(1));

    prepararBoton({ tipo: 'mover_cita', ref: 'c7' }, ctx);

    expect(ctx.citaAMover).toBe('c7');
    expect(ctx.citaAMoverVence).toEqual({ ref: 'c7', hasta: vence });
  });

  it('con el turno, Mover la apunta para ese turno (y el siguiente) y olvida un «muévela» sin cita', () => {
    const ctx = memoria({
      ...moviendo(5),
      moverPedido: { turno: 3, clientes: [40], citas: ['c7'] },
    });

    prepararBoton({ tipo: 'mover_cita', ref: 'c7' }, ctx, 4);

    expect(ctx.citaAMoverVence).toEqual({ ref: 'c7', hasta: vence, turno: 4 });
    expect(ctx.moverPedido).toBeNull();
  });

  it('Mover en otra cita: la intención pasa a esa, con su hora', () => {
    const otra: CitaRecordada = { ...CITA, ref: 'c8', id: 701 };
    const ctx = memoria({ ...moviendo(5), citas: [CITA, otra] });

    prepararBoton({ tipo: 'mover_cita', ref: 'c8' }, ctx);

    expect(ctx.citaAMover).toBe('c8');
    expect(ctx.citaAMoverVence).toEqual({ ref: 'c8', hasta: vence });
  });
});

describe('prepararBoton · elegir un cliente', () => {
  it('otro cliente que el de la cita que quería mover: deja de moverla', () => {
    const ctx = memoria({ clientes: [ANA, LUIS], ...moviendo() });

    prepararBoton({ tipo: 'elegir_cliente', ref: 'k2' }, ctx);

    expect(ctx.clienteFoco).toBe(41);
    expect(ctx.citaAMover).toBeNull();
    expect(ctx.citaAMoverVence).toBeNull();
  });

  it('el mismo cliente de la cita: la intención de moverla sigue', () => {
    const ctx = memoria({ clientes: [ANA, LUIS], ...moviendo() });

    prepararBoton({ tipo: 'elegir_cliente', ref: 'k1' }, ctx);

    expect(ctx.clienteFoco).toBe(40);
    expect(ctx.citaAMover).toBe('c7');
  });

  it('los huecos de reserva buscados sin cliente pasan a ser suyos (los de otro cliente o de mover, no)', () => {
    const ctx = memoria({
      clientes: [ANA, LUIS],
      huecos: [
        hueco('h3'),
        hueco('h4', { clienteId: 40 }),
        hueco('h5', { citaId: 700 }),
      ],
    });

    prepararBoton({ tipo: 'elegir_cliente', ref: 'k2' }, ctx);

    expect(ctx.huecos.map((h) => [h.ref, h.citaId, h.clienteId])).toEqual([
      ['h3', null, 41],
      ['h4', null, 40],
      ['h5', 700, null],
    ]);
    /* y el botón de ese hueco ya es una reserva para él */
    expect(
      prepararBoton({ tipo: 'elegir_hueco', ref: 'h3' }, ctx).herramienta,
    ).toEqual({
      nombre: 'preparar_reserva',
      args: { hueco_ref: 'h3', cliente_ref: 'k2' },
    });
  });
});

describe('prepararBoton · hueco de una búsqueda que pedía mover una cita', () => {
  /** Una cita de Luis que la agenda enseñó y aún se podía mover (Corte en la sede 3). */
  const deLuis = (
    ref: string,
    id: number,
    extra: Partial<CitaRecordada> = {},
  ) =>
    ({
      ref,
      id,
      sedeId: 3,
      clienteId: 41,
      clienteNombre: 'Luis Gil',
      resumen: `Corte de Luis Gil (${id})`,
      turno: 3,
      modificable: true,
      servicioId: 11,
      ...extra,
    }) satisfies CitaRecordada;
  /** El hueco h4 de reserva nueva (sin cliente) buscado cuando pedía mover la cita de Luis. */
  const marcado = (): HuecoNegocio => ({
    ...hueco('h4'),
    tramo: { servicioId: 11 } as HuecoNegocio['tramo'],
    pidioMover: { clienteId: 41 },
  });

  it('ninguna, una sola que encaja (no se elige sola), más de una, otra que no encaja o una que ya no se podía mover: se le pregunta y no se prepara nada (D1)', () => {
    const casos: CitaRecordada[][] = [
      [],
      [deLuis('c8', 800)],
      [deLuis('c8', 800), deLuis('c9', 900)],
      [deLuis('c8', 800, { servicioId: 12 })],
      [deLuis('c8', 800, { sedeId: 4 })],
      [deLuis('c8', 800, { modificable: false })],
    ];
    for (const citas of casos) {
      const ctx = memoria({
        clientes: [ANA, LUIS],
        clienteFoco: 40,
        citas,
        huecos: [marcado()],
      });

      const b = prepararBoton({ tipo: 'elegir_hueco', ref: 'h4' }, ctx);

      expect(b.herramienta).toBeNull();
      expect(b.pista).toContain(
        'No prepares nada aún: pregúntale de tú qué quiere hacer con «Luis Gil», por ejemplo: «¿Muevo su cita o le hago una reserva nueva?».',
      );
      expect(ctx.huecos[0].citaId).toBeNull();
      expect(ctx.huecos[0].pidioMover).toEqual({ clienteId: 41 });
    }
  });

  it('sin saber de quién: pregunta si quiere mover una cita (y de quién) o hacer una reserva nueva', () => {
    const ctx = memoria({
      clientes: [ANA],
      clienteFoco: 40,
      huecos: [{ ...marcado(), pidioMover: { clienteId: null } }],
    });

    const b = prepararBoton({ tipo: 'elegir_hueco', ref: 'h4' }, ctx);

    expect(b.herramienta).toBeNull();
    expect(b.pista).toContain(
      'pregúntale de tú, por ejemplo: «¿Quieres mover una cita o hacer una reserva nueva? ¿De quién es?»',
    );
  });
});

describe('prepararBoton · elegir un cliente lo hace de ahora', () => {
  it('con el turno, el cliente elegido queda marcado con él', () => {
    const ctx = memoria({ clientes: [{ ...ANA, turno: 1 }, LUIS] });

    prepararBoton({ tipo: 'elegir_cliente', ref: 'k2' }, ctx, 7);

    expect(ctx.clienteFoco).toBe(41);
    expect(ctx.clientes.find((c) => c.id === 41)?.turno).toBe(7);
    expect(ctx.clientes.find((c) => c.id === 40)?.turno).toBe(1);
  });
});

describe('prepararBoton · un hueco de reserva con un cambio pendiente del mismo cliente (FS-03)', () => {
  /** El cambio pendiente p21 de la cita c7 de un cliente. */
  const cambioDe = (clienteId: number): Partial<MemoriaNegocio> => ({
    citas: [CITA],
    propuesta: {
      ref: 'p21',
      tipo: 'CAMBIO',
      turno: 2,
      expiraEn: new Date(AHORA.getTime() + 10 * 60_000).toISOString(),
      clienteId,
      clienteNombre: clienteId === 40 ? 'Ana López' : 'Luis Gil',
      cliente: null,
      citaId: 700,
    },
  });

  it('no prepara otra cita sin decirlo: pregunta si mover su cita o hacer una reserva nueva', () => {
    const ctx = memoria({
      clientes: [ANA],
      clienteFoco: 40,
      huecos: [hueco('h25', { clienteId: 40 })],
      ...cambioDe(40),
    });

    const b = prepararBoton({ tipo: 'elegir_hueco', ref: 'h25' }, ctx, 5);

    expect(b.herramienta).toBeNull();
    expect(b.pista).toContain(
      'hay un cambio pendiente (p21) de la cita c7 de «Ana López»',
    );
    expect(b.pista).toContain(
      '«¿Quieres mover su cita a esa hora o hacer una reserva nueva?»',
    );
    /* el cambio sigue pendiente */
    expect(ctx.propuesta?.ref).toBe('p21');
  });

  it('si la búsqueda pedía otra cita, o el cambio es de otro cliente, el hueco es una reserva', () => {
    const casos: Array<[Partial<MemoriaNegocio>, HuecoNegocio]> = [
      [cambioDe(40), { ...hueco('h25', { clienteId: 40 }), otraCita: true }],
      [cambioDe(41), hueco('h25', { clienteId: 40 })],
    ];
    for (const [extra, h] of casos) {
      const ctx = memoria({
        clientes: [ANA, LUIS],
        clienteFoco: 40,
        huecos: [h],
        ...extra,
      });

      expect(
        prepararBoton({ tipo: 'elegir_hueco', ref: 'h25' }, ctx, 5).herramienta,
      ).toEqual({
        nombre: 'preparar_reserva',
        args: { hueco_ref: 'h25', cliente_ref: 'k1' },
      });
    }
  });
});
