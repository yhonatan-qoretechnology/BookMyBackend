/* ============================================================
   El «sí» del asistente del negocio: casos límite
   ------------------------------------------------------------
   El corpus grande va en negocio.corpus.spec.ts. Aquí, lo que
   cuesta: el nombre del cliente (entero, en parte, con
   tratamiento, con nombres que también son días), los pronombres
   pegados al verbo, los verbos de cada propuesta y lo que hace
   igual que la app.
============================================================ */

import { esSoloUnSi } from '../intencion';
import {
  esSoloUnSiNegocio,
  PropuestaParaConsentimiento,
  TipoPropuestaNegocio,
} from './consentimiento-negocio';

const ANA = 'Ana López';
const TIPOS: TipoPropuestaNegocio[] = [
  'RESERVA',
  'CANCELACION',
  'CAMBIO',
  'ALTA_CLIENTE',
];

const para = (
  tipo: TipoPropuestaNegocio,
  clienteNombre: string | null = ANA,
): PropuestaParaConsentimiento => ({ tipo, clienteNombre });

describe('esSoloUnSiNegocio', () => {
  it.each(['', '   ', '?', '¿', 'Sí?', '¿Lo reservas?', 'Sí, ¿para Ana?'])(
    '«%s»: sin texto o con una pregunta no es un «sí»',
    (texto) => {
      for (const tipo of TIPOS) {
        expect(esSoloUnSiNegocio(texto, para(tipo))).toBe(false);
      }
    },
  );

  it.each([
    'Sí, para Ana',
    'Sí, para López',
    'Sí, para Ana López',
    'sí, para ana lopez',
    'SÍ, PARA ÁNA LÓPEZ',
    'Sí, a Ana',
    'Sí, de Ana',
    'Sí, Ana',
    'Sí. Para Ana.',
    'Sí, para Ana!',
    'Yes, for Ana',
    'Yes, for López',
    "Yes, Ana's",
  ])('«%s»: el nombre del cliente, entero o en parte', (texto) => {
    expect(esSoloUnSiNegocio(texto, para('RESERVA'))).toBe(true);
  });

  it.each([
    ['Sí, para la señora López', ANA],
    ['Sí, para doña Ana', ANA],
    ['Sí, a nombre de Ana López', ANA],
    ['Sí, al señor López', 'Pedro López'],
    ['Sí, para el señor López', 'Pedro López'],
    ['Yes, for Mrs. López', ANA],
    ['Yes, for Mr López', 'Pedro López'],
    ['Yes, for Ms Ana López', ANA],
  ])('«%s»: con su tratamiento o «a nombre de» (%s)', (texto, cliente) => {
    expect(esSoloUnSiNegocio(texto, para('RESERVA', cliente))).toBe(true);
  });

  it.each([
    ['Resérvaselo', 'RESERVA'],
    ['Resérvasela', 'RESERVA'],
    ['Resérvale la cita', 'RESERVA'],
    ['Agéndasela', 'RESERVA'],
    ['Cancélasela', 'CANCELACION'],
    ['Cancélale la cita', 'CANCELACION'],
    ['Anúlasela', 'CANCELACION'],
    ['Muévesela', 'CAMBIO'],
    ['Cámbiasela', 'CAMBIO'],
    ['Reprográmasela', 'CAMBIO'],
    ['Créale la ficha', 'ALTA_CLIENTE'],
    ['Regístrasela', 'ALTA_CLIENTE'],
  ] as const)(
    '«%s»: el pronombre pegado es de la propuesta (%s)',
    (texto, tipo) => {
      expect(esSoloUnSiNegocio(texto, para(tipo))).toBe(true);
    },
  );

  it.each(['Resérvaselas', 'Resérvaselos a las dos'])(
    '«%s»: en plural habla de otra cosa',
    (texto) => {
      expect(esSoloUnSiNegocio(texto, para('RESERVA'))).toBe(false);
    },
  );

  it.each([
    'Sí, para Anabel',
    'Sí, para Marta',
    'Sí, para Lopera',
    'Sí, para Ana María',
    'Sí, para ella',
    'Yes, for her',
    'Yes, for Anne',
  ])('«%s»: otro nombre, aunque se parezca, no es el cliente', (texto) => {
    expect(esSoloUnSiNegocio(texto, para('RESERVA'))).toBe(false);
  });

  it('un nombre que también es un día o un mes no se quita solo', () => {
    const domingo = para('RESERVA', 'Domingo Pérez');
    expect(esSoloUnSiNegocio('Sí, el domingo', domingo)).toBe(false);
    expect(esSoloUnSiNegocio('Sí, para domingo', domingo)).toBe(false);
    expect(esSoloUnSiNegocio('Sí, para Domingo Pérez', domingo)).toBe(true);
    const abril = para('RESERVA', 'Abril Gómez');
    expect(esSoloUnSiNegocio('Sí, en abril', abril)).toBe(false);
    expect(esSoloUnSiNegocio('Sí, para Abril', abril)).toBe(false);
    expect(esSoloUnSiNegocio('Sí, para Abril Gómez', abril)).toBe(true);
  });

  it('el nombre no se junta por encima de una coma', () => {
    const domingo = para('RESERVA', 'Domingo Pérez');
    expect(esSoloUnSiNegocio('Sí, domingo, Pérez', domingo)).toBe(false);
    expect(esSoloUnSiNegocio('Sí, para Ana, López', para('RESERVA'))).toBe(
      true,
    );
  });

  it('las partículas del apellido no bastan solas', () => {
    const cruz = para('RESERVA', 'María de la Cruz');
    expect(esSoloUnSiNegocio('Sí, para María', cruz)).toBe(true);
    expect(esSoloUnSiNegocio('Sí, para De la Cruz', cruz)).toBe(true);
    expect(esSoloUnSiNegocio('Sí, para la', cruz)).toBe(false);
    expect(esSoloUnSiNegocio('Sí, de la mañana', cruz)).toBe(false);
  });

  it('sin cliente en la propuesta, un nombre es algo más', () => {
    for (const tipo of TIPOS) {
      expect(esSoloUnSiNegocio('Sí', para(tipo, null))).toBe(true);
      expect(esSoloUnSiNegocio('Sí, para Ana', para(tipo, null))).toBe(false);
    }
  });

  it.each([
    'Sí, para Ana, a las 11',
    'Sí, para Ana y para Marta',
    'Sí, para Ana, pero el lunes',
    'Sí, para Ana o',
    'Sí, para Ana y',
    'Sí, para Ana, and',
    'Sí, para Ana, y otra para Marta',
    'Sí, para Ana no',
    'No, para Ana no',
  ])('«%s»: el nombre no tapa lo demás', (texto) => {
    for (const tipo of TIPOS) {
      expect(esSoloUnSiNegocio(texto, para(tipo))).toBe(false);
    }
  });

  it('un mensaje largo no es un «sí» a secas', () => {
    const largo = `Sí, ${'por favor, '.repeat(10)}para Ana`;
    expect(esSoloUnSiNegocio(largo, para('RESERVA'))).toBe(false);
    expect(
      esSoloUnSiNegocio(
        'Sí, para Ana López, gracias, muchas gracias, de verdad, eres muy rápida',
        para('RESERVA'),
      ),
    ).toBe(false);
  });

  /* Cada propuesta con sus verbos; los de otra no valen. */
  it.each([
    ['Resérvala', [true, false, false, false]],
    ['Agéndala', [true, false, false, false]],
    ['Cancélala', [false, true, false, false]],
    ['Anúlala', [false, true, false, false]],
    ['Muévela', [false, false, true, false]],
    ['Cámbiala', [false, false, true, false]],
    ['Dale de alta', [false, false, false, true]],
    ['Créalo', [false, false, false, true]],
    ['Confirmo la reserva', [true, false, false, false]],
    ['Confirmo la cancelación', [false, true, false, false]],
    ['Confirmo el cambio', [false, false, true, false]],
    ['Confirmo el alta', [false, false, false, true]],
    ['Yes, book it', [true, false, false, false]],
    ['Yes, cancel it', [false, true, false, false]],
    ['Yes, move it', [false, false, true, false]],
    ['Yes, add her as a client', [false, false, false, true]],
    ['Sí', [true, true, true, true]],
    ['Confirmo', [true, true, true, true]],
  ] as const)(
    '«%s»: RESERVA, CANCELACION, CAMBIO, ALTA_CLIENTE → %j',
    (texto, esperado) => {
      expect(TIPOS.map((tipo) => esSoloUnSiNegocio(texto, para(tipo)))).toEqual(
        esperado,
      );
    },
  );

  it.each(['Cambiar', 'Cambia', 'Change', 'Cambiar algo', 'Sí, cambiar'])(
    '«%s»: el botón Cambiar no es un «sí» al cambio',
    (texto) => {
      expect(esSoloUnSiNegocio(texto, para('CAMBIO'))).toBe(false);
    },
  );

  it.each([
    'ok, gracias',
    'perfecto',
    'genial, gracias',
    'Perfecto, gracias, Ana',
    'sounds good',
    'thanks',
    'great',
    'Ok thanks, Ana',
  ])('«%s»: la cortesía sola no confirma, como en la app', (texto) => {
    for (const tipo of TIPOS) {
      expect(esSoloUnSiNegocio(texto, para(tipo))).toBe(false);
    }
  });

  /* Sin nombre de por medio, el veredicto de la app tal cual. */
  it.each([
    'Sí',
    'Siii',
    'Vale, adelante',
    'Confirmo la reserva',
    'Confirmo la cancelación',
    'Yes please',
    'Yes, book it',
    'Yes, cancel it',
    'Sí, pero a las 11',
    'Sí, con Lucía',
    'vale no',
    'Gracias',
    'Ok thanks',
    'Sí, y',
    'Confirmo la reserva y',
    'Sí, cancelar la de mañana',
    'Claro que sí, muchas gracias',
    'Do it please',
  ])('«%s»: sin nombre, igual que la app', (texto) => {
    for (const tipo of ['RESERVA', 'CANCELACION'] as const) {
      expect(esSoloUnSiNegocio(texto, para(tipo, null))).toBe(
        esSoloUnSi(texto, tipo),
      );
    }
  });
});
