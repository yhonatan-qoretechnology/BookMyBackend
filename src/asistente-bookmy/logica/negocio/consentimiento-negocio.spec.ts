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
  esNombreDeMujerNegocio,
  esSoloUnSiNegocio,
  pronombreDeOtroSexoNegocio,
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

  /* Lo que cuenta del cliente no es el «sí» de quien escribe. */
  it.each([
    'Ana confirmó',
    'Ana confirmed',
    'Ana confirmed it',
    'Confirmed, Ana',
    'Confirmó Ana',
    'Ana López confirmó',
    'Ana confirmó, gracias',
    'Ana: confirmado',
    'Ana confirmo',
    'Ana confirma',
    'Sí, Ana confirmó',
    "Ana's confirmed",
    'Confirmó',
    'Ana aceptó',
    'Ana confirmó su cita',
    'Ana cancela',
    'Ana reserva',
    'Sí, Ana, cancela',
    'Ana López: reserva',
  ])('«%s»: lo que hizo o quiere el cliente no confirma', (texto) => {
    for (const tipo of TIPOS) {
      expect(esSoloUnSiNegocio(texto, para(tipo))).toBe(false);
    }
  });

  it.each([
    'Confirmo la reserva de Ana',
    'Confirmado para Ana',
    'Confirmed for Ana',
    "Yes, confirm Ana's appointment",
    'Confírmasela a Ana',
    'Sí, Ana',
  ])('«%s»: confirmar para el cliente sí confirma', (texto) => {
    expect(esSoloUnSiNegocio(texto, para('RESERVA'))).toBe(true);
  });

  /* El tratamiento o el artículo tienen que ser del sexo del cliente. */
  it.each([
    ['Sí, para el señor López', ANA],
    ['Sí, al señor López', ANA],
    ['Sí, para el Sr. López', ANA],
    ['Sí, para Mr. López', ANA],
    ['Yes, for Mr López', ANA],
    ['Yes, for Mr. López', ANA],
    ['Sí, para don López', ANA],
    ['Sí, para el López', ANA],
    ['Sí, para la señora López', 'Pedro López'],
    ['Yes, for Mrs López', 'Pedro López'],
    ['Sí, para la López', 'Pedro López'],
    ['Sí, para la señora Pérez', 'Kiran Pérez'],
    ['Sí, para el señor Pérez', 'Kiran Pérez'],
    ['Yes, cancel his appointment', ANA],
    ['Book him', ANA],
    ['Yes, book her', 'Pedro López'],
  ])('«%s»: un tratamiento de otro sexo no es el cliente (%s)', (texto, c) => {
    for (const tipo of TIPOS) {
      expect(esSoloUnSiNegocio(texto, para(tipo, c))).toBe(false);
    }
  });

  it.each([
    ['Sí, para la Ana', ANA],
    ['Sí, para la Dra. López', ANA],
    ['Yes, for Dr López', ANA],
    ['Sí, para el Dr. López', 'Pedro López'],
    ['Sí, para el López', 'Pedro López'],
    ['Sí, para la señora García', 'María José García'],
    ['Sí, para el señor Ruiz', 'José María Ruiz'],
    ['Sí, para Pérez', 'Kiran Pérez'],
  ])('«%s»: tratamiento neutro o de su sexo (%s)', (texto, c) => {
    expect(esSoloUnSiNegocio(texto, para('RESERVA', c))).toBe(true);
  });

  it('el segundo nombre de pila de otro sexo, suelto, no es el cliente', () => {
    const mariaJose = para('RESERVA', 'María José García');
    expect(esSoloUnSiNegocio('Sí, para José', mariaJose)).toBe(false);
    expect(esSoloUnSiNegocio('Sí, para José García', mariaJose)).toBe(false);
    expect(esSoloUnSiNegocio('Sí, para María', mariaJose)).toBe(true);
    expect(esSoloUnSiNegocio('Sí, para María José', mariaJose)).toBe(true);
    expect(esSoloUnSiNegocio('Sí, para García', mariaJose)).toBe(true);
    const joseMaria = para('RESERVA', 'José María Ruiz');
    expect(esSoloUnSiNegocio('Sí, para María', joseMaria)).toBe(false);
    expect(esSoloUnSiNegocio('Sí, para José', joseMaria)).toBe(true);
    /* Un apellido que también es nombre sigue siendo el apellido. */
    const anaMartin = para('RESERVA', 'Ana Martín');
    expect(esSoloUnSiNegocio('Sí, para Martín', anaMartin)).toBe(true);
  });

  /* Lo que no es de un «sí»: otra escritura, un emoji de duda o de no, una pregunta. */
  it.each([
    'Sí ❌',
    'Sí 👎',
    'Sí 🚫',
    'Sí 🛑',
    'Sí ✋',
    'Sí 🙄',
    'Sí 😒',
    'Sí 🤔',
    'Sí... 🤔',
    'Sí 😂😂😂',
    'Sí ❓',
    'Sí, нет',
    'Sí, 不',
    'Sí, 明天',
    'Sí, Марта',
    'Sí, 李娜',
    'Sí, Σοφία',
    'Sí, Ｍａｒｔａ',
    'Sí？',
    'Sí؟',
    'Sí﹖',
    'Sí⸮',
    'Confirm？',
    'Ok？',
    'Sí\u200b',
    'Gracias 👍',
  ])('«%s»: con algo que no es de un «sí» no confirma', (texto) => {
    for (const tipo of TIPOS) {
      expect(esSoloUnSiNegocio(texto, para(tipo))).toBe(false);
    }
  });

  it.each([
    'Sí 👍',
    '👍',
    '👍🏽',
    '✅',
    'Sí ✔️',
    'Sí, gracias 😊',
    'Sí 🙏',
    'Confirmo ✅',
    'Ｓí',
    'Sí…',
  ])('«%s»: los emojis de decir que sí no estorban', (texto) => {
    for (const tipo of TIPOS) {
      expect(esSoloUnSiNegocio(texto, para(tipo))).toBe(true);
    }
  });

  /* «Sí» claros que antes no se entendían. */
  it.each([
    ['Sí, la de Ana', [true, true, true, true]],
    ['Sí, para la Ana', [true, true, true, true]],
    ['Cancela la de Ana', [false, true, false, false]],
    ['Elimínala', [false, true, false, false]],
    ['Bórrala', [false, true, false, false]],
    ['Sí, elimina la cita', [false, true, false, false]],
    ['Pásala', [false, false, true, false]],
    ['Anótala', [true, false, false, false]],
    ['Resérbala', [true, false, false, false]],
    ['Yes, book Ana López in', [true, false, false, false]],
    ['Yes, book her in', [true, false, false, false]],
    ['Añádela', [false, false, false, true]],
    ['Sí, añade a Ana', [false, false, false, true]],
    ['Yes, add Ana as a client', [false, false, false, true]],
    ['Venga, sí', [true, true, true, true]],
    ['Sí, venga', [true, true, true, true]],
    ['Sip', [true, true, true, true]],
    ['Yup', [true, true, true, true]],
    ['Dale pues', [true, true, true, true]],
    ['Afirmativo', [true, true, true, true]],
    ['Procede', [true, true, true, true]],
    ['Proceed', [true, true, true, true]],
    ['Go for it', [true, true, true, true]],
    ['Yess', [true, true, true, true]],
    ['Okk', [true, true, true, true]],
    ['Oki', [true, true, true, true]],
    ['Valee', [true, true, true, true]],
    ['Comfirmo', [true, true, true, true]],
  ] as const)(
    '«%s»: RESERVA, CANCELACION, CAMBIO, ALTA_CLIENTE → %j',
    (texto, esperado) => {
      expect(TIPOS.map((tipo) => esSoloUnSiNegocio(texto, para(tipo)))).toEqual(
        esperado,
      );
    },
  );

  it.each([
    'Pásala al lunes',
    'Borra a Ana',
    'Añade',
    'Venga, gracias',
    'Venga ya',
    'Venga',
    'Sí, la de Marta',
    'Sí, la de mañana',
    'Elimínala y resérvale otra',
  ])('«%s»: con lo nuevo, lo demás sigue sin confirmar', (texto) => {
    for (const tipo of TIPOS) {
      expect(esSoloUnSiNegocio(texto, para(tipo))).toBe(false);
    }
  });

  it('adelantar o retrasar confirma solo en el sentido del cambio', () => {
    const cambio = (
      sentido: PropuestaParaConsentimiento['sentido'],
    ): PropuestaParaConsentimiento => ({ ...para('CAMBIO'), sentido });
    expect(esSoloUnSiNegocio('Sí, adelántala', cambio('antes'))).toBe(true);
    expect(esSoloUnSiNegocio('Adelántasela a Ana', cambio('antes'))).toBe(true);
    expect(esSoloUnSiNegocio('Sí, retrásala', cambio('antes'))).toBe(false);
    expect(esSoloUnSiNegocio('Sí, retrásala', cambio('despues'))).toBe(true);
    expect(esSoloUnSiNegocio('Sí, atrásala', cambio('despues'))).toBe(true);
    expect(esSoloUnSiNegocio('Sí, adelántala', cambio('despues'))).toBe(false);
    /* Sin saber el sentido, no. */
    expect(esSoloUnSiNegocio('Sí, adelántala', cambio(null))).toBe(false);
    expect(esSoloUnSiNegocio('Sí, adelántala', para('CAMBIO'))).toBe(false);
    expect(
      esSoloUnSiNegocio('Sí, adelántala', {
        ...para('RESERVA'),
        sentido: 'antes',
      }),
    ).toBe(false);
  });

  it('el cambio de profesional confirma solo si cambia el profesional', () => {
    const texto = 'Confirmo el cambio de profesional';
    expect(
      esSoloUnSiNegocio(texto, { ...para('CAMBIO'), cambiaProfesional: true }),
    ).toBe(true);
    expect(
      esSoloUnSiNegocio(texto, { ...para('CAMBIO'), cambiaProfesional: false }),
    ).toBe(false);
    expect(esSoloUnSiNegocio(texto, para('CAMBIO'))).toBe(false);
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

describe('el sexo por el primer nombre (R4M-14 y R4F-04)', () => {
  it('pronombreDeOtroSexoNegocio: «him» o «él» con Ana; «her» o «ella» con Luis', () => {
    expect(pronombreDeOtroSexoNegocio('him', ANA)).toBe(true);
    expect(pronombreDeOtroSexoNegocio('el', ANA)).toBe(true);
    expect(pronombreDeOtroSexoNegocio('her', ANA)).toBe(false);
    expect(pronombreDeOtroSexoNegocio('ella', ANA)).toBe(false);
    expect(pronombreDeOtroSexoNegocio('her', 'Luis Gil')).toBe(true);
    expect(pronombreDeOtroSexoNegocio('ella', 'Luis Gil')).toBe(true);
    expect(pronombreDeOtroSexoNegocio('him', 'Luis Gil')).toBe(false);
    /* Sin saber el sexo del cliente, nunca es «del otro». */
    expect(pronombreDeOtroSexoNegocio('him', 'Alex Pérez')).toBe(false);
    expect(pronombreDeOtroSexoNegocio('her', null)).toBe(false);
  });

  it('esNombreDeMujerNegocio: sí, no, o null si no se sabe', () => {
    expect(esNombreDeMujerNegocio('Lucía Fernández')).toBe(true);
    expect(esNombreDeMujerNegocio('Lucia Fernandez')).toBe(true);
    expect(esNombreDeMujerNegocio('Iván Torres')).toBe(false);
    expect(esNombreDeMujerNegocio('Alex')).toBeNull();
    expect(esNombreDeMujerNegocio('')).toBeNull();
    expect(esNombreDeMujerNegocio(null)).toBeNull();
    expect(esNombreDeMujerNegocio(undefined)).toBeNull();
  });
});

/* FL-06 (prueba final en vivo, 23/12): «yes pls» y «q si!!» no
   confirmaban. Los «sí» informales claros cuentan donde cuenta un «sí» a
   secas; con un cambio, una condición, una pregunta, una negación, otra
   persona o algo más, no. La puerta de la app no cambia. */
describe('FL-06: los «sí» informales', () => {
  const SI_INFORMALES = [
    'yes pls',
    'Yes pls!',
    'yes plz',
    'Yes please!!',
    'yesss pls',
    'yes pleaseee',
    'Yeees',
    'yeppp',
    'q si',
    'q si!!',
    'Q sí!!',
    'que sí',
    'Que si',
    '¡Que sí!',
    'Que siii',
    'Sí que sí',
    'Que sí, que sí',
    'sí sí',
    'Sí, sí',
    'sisi',
    'sii',
    'siii!!',
    'sip',
    'sipp',
    'Siiip',
    'dale',
    'Daleee',
    'Dale!!',
    'ok dale',
    'Ok, dale!',
    'okaaay',
    'Vaaale',
    'Sí porfi',
    'Sí xfa',
    'Sí, porfaaa',
    'Sí 🙂',
    'Dale 🙌',
    'yes 👏🏽',
    'Sí ❤️',
    'ok 💪',
    'Sí, para Ana 😀',
    'q si, para Ana',
  ];

  it.each(SI_INFORMALES)(
    '«%s»: confirma en las cuatro propuestas, con y sin cliente',
    (texto) => {
      for (const tipo of TIPOS) {
        expect(esSoloUnSiNegocio(texto, para(tipo))).toBe(true);
        expect(esSoloUnSiNegocio(texto, para(tipo))).toBe(
          esSoloUnSiNegocio('Sí', para(tipo)),
        );
      }
      if (!/ana/i.test(texto)) {
        for (const tipo of TIPOS) {
          expect(esSoloUnSiNegocio(texto, para(tipo, null))).toBe(true);
        }
      }
    },
  );

  it.each([
    'sí pero…',
    'Sí, pero mañana',
    'yes, but…',
    'Yes, but at 12',
    'sí, para Pedro',
    'yes pls, for Pedro',
    '¿sí?',
    '¿que sí?',
    'q si?',
    'no sé, sí',
    'No, que sí',
    'ok, mañana',
    'Dale, mañana',
    'q si a las 5',
    'q si pero',
    'sip, pero',
    'que sí qué',
    'que sí que no',
    'creo que sí',
    'dice que sí',
    'Ana dice que sí',
    'Pedro dice que sí',
    'Sí, Valle',
    'Valle',
    'q',
    'que',
    'pls',
    'porfi',
    'xfa',
    '🙂',
    '🙌',
    '❤️',
    'Sí 😂',
    'Sí 😉',
    'Sí 🤔',
    'Ok pls cámbiala al lunes',
    'Yes pls, and book Pedro too',
  ])('«%s»: no confirma en ninguna propuesta', (texto) => {
    for (const tipo of TIPOS) {
      expect(esSoloUnSiNegocio(texto, para(tipo))).toBe(false);
      expect(esSoloUnSiNegocio(texto, para(tipo, null))).toBe(false);
    }
  });

  it('la puerta de la app no lee «q sí»; «yes pls» y «¡que sí!», desde el 30/12/2026', () => {
    expect(esSoloUnSi('q si', 'RESERVA')).toBe(false);
    expect(esSoloUnSi('yes pls', 'RESERVA')).toBe(true);
    expect(esSoloUnSi('que si', 'CANCELACION')).toBe(true);
    expect(esSoloUnSi('creo que si', 'CANCELACION')).toBe(false);
    expect(esSoloUnSi('yes please', 'RESERVA')).toBe(true);
  });

  it('4.000 caracteres raros: no confirman y no tardan', () => {
    const largo = (trozo: string) =>
      trozo.repeat(Math.ceil(4000 / trozo.length)).slice(0, 4000);
    for (const trozo of [
      'siiii',
      'sisi',
      'q si ',
      'que si ',
      'yes pls ',
      'okokok',
      'vaaaale ',
      'porfi ',
      '🙂 ',
      'si 🙂 ',
    ]) {
      const texto = largo(trozo);
      for (const tipo of TIPOS) {
        const inicio = process.hrtime.bigint();
        const si = esSoloUnSiNegocio(texto, para(tipo));
        const ms = Number(process.hrtime.bigint() - inicio) / 1e6;
        expect([trozo, tipo, si, ms < 20]).toEqual([trozo, tipo, false, true]);
      }
    }
  });
});

/* Octava ronda (23/12, L22 msg 3542): lo que el cliente dijo, contado, no
   es el «sí» de quien escribe; la orden suya que va con ello, sí. */
describe('el «sí» del cliente, contado, con la orden de quien escribe (octava ronda)', () => {
  const CARLOS = 'Carlos Vidal';
  const ELENA = 'Elena Soto';

  it.each([
    /* L22, msg 3542: el cambio de Carlos Vidal */
    ['dice que si, confirmalo', 'CAMBIO', CARLOS],
    ['Dice que sí, confírmalo', 'CAMBIO', CARLOS],
    ['dice que sí confírmalo', 'CAMBIO', CARLOS],
    ['Carlos dice que sí, confírmalo', 'CAMBIO', CARLOS],
    ['Él dice que sí, adelante', 'CAMBIO', CARLOS],
    ['Me ha dicho que sí, muévela', 'CAMBIO', CARLOS],
    ['Dice que le va bien, adelante', 'CAMBIO', CARLOS],
    ['Ana dice que sí, confírmala', 'RESERVA', ANA],
    ['La señora López dice que sí, resérvala', 'RESERVA', ANA],
    ['La clienta dice que sí, hazlo', 'RESERVA', ANA],
    /* L22 y el encargo: «Elena ya lo confirmó» con su orden detrás */
    ['Elena ya lo confirmó, hazlo', 'RESERVA', ELENA],
    ['Elena me lo ha confirmado, adelante', 'RESERVA', ELENA],
    ['Ya me ha dicho que sí, dale', 'RESERVA', ANA],
    ['Ana está de acuerdo, cancélala', 'CANCELACION', ANA],
    ['Dice que sí, confírmalo por favor', 'CANCELACION', ANA],
    ['Dice que sí, dale de alta', 'ALTA_CLIENTE', ANA],
    /* la orden delante y lo contado detrás */
    ['Confírmalo, que dice que sí', 'RESERVA', ANA],
    ['Hazlo, ya me lo ha confirmado', 'RESERVA', ANA],
    ['Confirmo, Ana dice que sí', 'RESERVA', ANA],
    ['She said yes, go ahead', 'RESERVA', ANA],
    ['Ana has agreed, book it', 'RESERVA', ANA],
    ['Go ahead, she said yes', 'RESERVA', ANA],
  ] as const)(
    '«%s» (%s de %s): la orden es de quien escribe',
    (texto, tipo, cliente) => {
      expect(esSoloUnSiNegocio(texto, para(tipo, cliente))).toBe(true);
    },
  );

  it.each([
    /* lo contado solo: puede ser lo que le dijo el cliente */
    ['dice que sí', ANA],
    ['Dice que sí.', ANA],
    ['Ana dice que sí', ANA],
    ['Elena ya lo confirmó', ELENA],
    ['Me ha dicho que sí', ANA],
    ['She said yes', ANA],
    /* con un «sí» a secas detrás: ¿es suyo o del cliente? */
    ['Dice que sí, sí', ANA],
    ['Dice que sí, vale', ANA],
    ['Dice que sí, ok', ANA],
    ['Dice que sí, confirmado', ANA],
    ['Ana confirmó, gracias', ANA],
    ['Elena confirmó, ok', ELENA],
    /* otra persona, una condición, otra cosa o una pregunta */
    ['Marta dice que sí, confírmalo', ANA],
    ['Pedro dice que sí, confírmala', ANA],
    ['El señor López dice que sí, confírmala', ANA],
    ['Él dice que sí, adelante', ANA],
    ['He said yes, go ahead', ANA],
    ['Dice que no, confírmalo', ANA],
    ['Creo que sí, confírmalo', ANA],
    ['Dice que sí, confírmalo para el jueves', ANA],
    ['Dice que sí pero a las 11, confírmalo', ANA],
    ['Dice que sí, ¿lo confirmas?', ANA],
    ['Dice que sí, confirmó', ANA],
    ['Ana dice que sí, Ana confirma', ANA],
    ['Ana confirma, ya lo confirmó', ANA],
  ])('«%s» (%s): no confirma en ninguna propuesta', (texto, cliente) => {
    for (const tipo of TIPOS) {
      expect([tipo, esSoloUnSiNegocio(texto, para(tipo, cliente))]).toEqual([
        tipo,
        false,
      ]);
    }
  });

  it('sin cliente en la propuesta, solo vale lo contado sin decir quién', () => {
    for (const tipo of TIPOS) {
      expect(
        esSoloUnSiNegocio('Dice que sí, confírmalo', para(tipo, null)),
      ).toBe(true);
      expect(
        esSoloUnSiNegocio('Ana dice que sí, confírmalo', para(tipo, null)),
      ).toBe(false);
    }
  });

  it('la orden tiene que ser de la propuesta: «cancélala» no reserva ni mueve', () => {
    const dice = 'Dice que sí, cancélala';
    expect(TIPOS.map((tipo) => esSoloUnSiNegocio(dice, para(tipo)))).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });

  /* Revisión de la octava ronda (R6B-1, con las tarjetas de L22, msg
     3539): «confirma», «reserva», «cancela» o «anula» sueltos se escriben
     igual que «él confirma»: tras lo contado («Carlos dice que sí y
     confirma», «Ana acepta y cancela») siguen contando lo que hizo el
     cliente. Antes de esta ronda no confirmaban, y «Ana cancela» sola
     tampoco. Con su pronombre («y resérvala») sí es la orden de quien
     escribe. */
  it.each([
    ['Carlos dice que sí y confirma', 'CAMBIO', CARLOS],
    ['Carlos acepta y confirma', 'CAMBIO', CARLOS],
    ['dice que si y confirma', 'CAMBIO', CARLOS],
    ['Carlos está de acuerdo y confirma', 'CAMBIO', CARLOS],
    ['Carlos ya lo confirmó y confirma', 'CAMBIO', CARLOS],
    ['Carlos dice que sí y lo confirma', 'CAMBIO', CARLOS],
    ['Carlos dice que sí, confirma', 'CAMBIO', CARLOS],
    ['Ana acepta y cancela', 'CANCELACION', ANA],
    ['dice que sí y cancela', 'CANCELACION', ANA],
    ['ella está de acuerdo y cancela', 'CANCELACION', ANA],
    ['la clienta acepta y cancela', 'CANCELACION', ANA],
    ['Ana dice que sí y anula', 'CANCELACION', ANA],
    ['Ana confirma y reserva', 'RESERVA', ANA],
    ['Ana lo confirma y reserva', 'RESERVA', ANA],
    ['Ana dice que sí y reserva', 'RESERVA', ANA],
    ['Ana dice que le va bien y reserva', 'RESERVA', ANA],
    ['Ana dice que sí, reserva', 'RESERVA', ANA],
  ] as const)(
    '«%s» (%s de %s): el verbo suelto sigue siendo lo que cuenta del cliente, no confirma (R6B-1)',
    (texto, tipo, cliente) => {
      expect(esSoloUnSiNegocio(texto, para(tipo, cliente))).toBe(false);
    },
  );

  it.each([
    ['Ana dice que sí y resérvala', 'RESERVA', ANA],
    ['Carlos dice que sí y muévela', 'CAMBIO', CARLOS],
    ['Ana acepta y cancélala', 'CANCELACION', ANA],
    ['Carlos dice que sí y hazlo', 'CAMBIO', CARLOS],
  ] as const)(
    '«%s» (%s de %s): con su pronombre es la orden de quien escribe (R6B-1)',
    (texto, tipo, cliente) => {
      expect(esSoloUnSiNegocio(texto, para(tipo, cliente))).toBe(true);
    },
  );
});
