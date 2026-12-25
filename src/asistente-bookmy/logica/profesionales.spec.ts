import {
  formasDeLosNombres,
  leValeOtroProfesional,
  profesionalesNombrados,
  profesionalNombrado,
} from './profesionales';

/* Glow Benalmádena (sede 1), con los nombres tal cual están en la base de datos. */
const BENALMADENA = [
  { id: 1, nombre: 'Nayomi Clenshaw' },
  { id: 2, nombre: 'Priscilla Cuero' },
  { id: 3, nombre: 'Francesca D.' },
  { id: 4, nombre: 'Katy Alvarez' },
  { id: 5, nombre: 'Valentina Sa...' },
  { id: 6, nombre: 'Laura Perez' },
];

describe('profesionalNombrado', () => {
  it.each([
    [
      'Quiero reservar una manicura semipermanente en Glow Benalmádena con Katy Alvarez el lunes 4 de enero a las 12:30',
      4,
    ],
    ['Con Katy Alvarez a las 12:30, por favor', 4],
    ['con katy álvarez', 4],
    ['¿Puede ser con Katy?', 4],
    ['con katy', 4],
    ['Katy tiene hueco el lunes?', 4],
    ['Prefiero a Laura', 6],
    ['With Katy please', 4],
    ['con Francesca Díaz', 3],
    ['con Valentina Sánchez', 5],
    ['Katy no, mejor con Laura', 6],
    ['Quiero con Katy, no con Laura', 4],
  ])('«%s» nombra al %s', (texto, id) => {
    expect(profesionalNombrado(texto, BENALMADENA)?.id).toBe(id);
  });

  it.each([
    ['Quiero una manicura el lunes'],
    /* dos personas: no se elige */
    ['con Katy o con Laura'],
    /* negado o descartado */
    ['no quiero con Katy'],
    ['con cualquiera menos Katy'],
    ['que no sea Katy'],
    ['sin Katy, gracias'],
    ['anyone but Katy'],
    /* el nombre de pila en minúscula y sin «con» delante no es un nombre */
    ['uñas color katy'],
  ])('«%s» no nombra a nadie', (texto) => {
    expect(profesionalNombrado(texto, BENALMADENA)).toBeNull();
  });

  it('un nombre de pila repetido en la lista solo vale con el apellido', () => {
    const lista = [...BENALMADENA, { id: 9, nombre: 'Laura Galvis' }];
    expect(profesionalNombrado('con Laura', lista)).toBeNull();
    expect(profesionalNombrado('con Laura Galvis', lista)?.id).toBe(9);
    expect(profesionalNombrado('con Laura Pérez', lista)?.id).toBe(6);
  });

  it('el nombre del negocio no nombra a nadie', () => {
    const lista = [
      { id: 21, nombre: 'Lucía' },
      { id: 22, nombre: 'Marta Ruiz' },
    ];
    expect(
      profesionalNombrado('Quiero un corte en Peluquería Lucía mañana', lista, [
        'Peluquería Lucía',
      ]),
    ).toBeNull();
    expect(
      profesionalNombrado(
        'Quiero un corte con Lucía en Peluquería Lucía',
        lista,
        ['Peluquería Lucía'],
      )?.id,
    ).toBe(21);
  });

  it('sin lista o sin texto, nadie', () => {
    expect(profesionalNombrado('con Katy', [])).toBeNull();
    expect(profesionalNombrado(null, BENALMADENA)).toBeNull();
    expect(profesionalesNombrados('con Katy y con Laura', BENALMADENA).map((p) => p.id)).toEqual([4, 6]);
  });
});

/* La revisión de la ronda de la app: nombres que no son de nadie de la
   lista y en directo se forzaban (Demo Playa: Paula Gomez e Ivan Torres;
   la habitual, Paula Flecha, es de Glow Fuengirola). */
describe('profesionalNombrado: en la duda, nadie', () => {
  const PLAYA = [
    { id: 27, nombre: 'Paula Gomez' },
    { id: 28, nombre: 'Ivan Torres' },
  ];
  const HABITUAL = { otros: [{ id: 7, nombre: 'Paula Flecha' }] };

  it.each([
    /* el nombre de pila con otro apellido es otra persona */
    ['Quiero un corte con Paula Flecha en Demo Playa el jueves 7', PLAYA, {}],
    ['Quiero una manicura con Laura Galvis en Glow Benalmádena', BENALMADENA, {}],
    /* el nombre entero de la habitual, aunque vaya en minúscula */
    ['quiero un corte con paula flecha en demo playa', PLAYA, HABITUAL],
    /* el mismo nombre de pila que la habitual de otra sede: no se sabe cuál */
    ['Quiero un corte con Paula en Demo Playa', PLAYA, HABITUAL],
    /* otra persona: quien escribe, un familiar, para quién es, una firma */
    ['Hola, soy Laura. Quiero una manicura en Glow Benalmádena el lunes 4 de enero', BENALMADENA, {}],
    ['Me llamo Laura y quiero una manicura el lunes', BENALMADENA, {}],
    ["Hi, I'm Laura. I'd like a manicure on Monday", BENALMADENA, {}],
    ['My name is Laura, any slot on Monday?', BENALMADENA, {}],
    ['Quiero reservar para mi hija Laura una manicura en Glow Benalmádena el lunes', BENALMADENA, {}],
    ['Una manicura para Laura el lunes, por favor', BENALMADENA, {}],
    ['Una manicura en Glow Benalmádena el lunes 4 a las 12:30. Gracias, Laura', BENALMADENA, {}],
    ['Una manicura el lunes 4 a las 12:30. Un saludo, Laura', BENALMADENA, {}],
    ['Una manicura el lunes', BENALMADENA, { suNombre: 'Laura Gómez' }],
    ['Laura: una manicura el lunes', BENALMADENA, { suNombre: 'Laura Gómez' }],
    /* lo que ya pasó */
    ['La última vez fui con Katy. Quiero una manicura el lunes', BENALMADENA, {}],
    ['Antes iba con Katy y ahora vengo al centro', BENALMADENA, {}],
    /* un nombre que también es una palabra, en minúscula */
    ['Quiero manicura y depilación con luz pulsada', [...BENALMADENA, { id: 9, nombre: 'Luz Marina Gomez' }], {}],
    ['Uñas con rosa palo', [...BENALMADENA, { id: 10, nombre: 'Rosa Martin' }], {}],
  ] as Array<[string, Array<{ id: number; nombre: string }>, Record<string, unknown>]>)(
    '«%s» no nombra a nadie',
    (texto, lista, delChat) => {
      expect(profesionalNombrado(texto, lista, ['Glow Benalmádena', 'Demo Playa'], delChat)).toBeNull();
    },
  );

  it.each([
    /* con su apellido, o el nombre de pila solo y sin dudas */
    ['Quiero un corte con Paula Gomez en Demo Playa', PLAYA, HABITUAL, 27],
    ['Con Ivan, por favor', PLAYA, HABITUAL, 28],
    ['con paula gomez', PLAYA, HABITUAL, 27],
    /* la habitual en su sede (la misma en la lista y entre los otros) */
    ['Con Paula, como siempre', [{ id: 7, nombre: 'Paula Flecha' }, { id: 8, nombre: 'Laura Galvis' }], HABITUAL, 7],
    /* su propio nombre con «con» o «a» delante sí es la profesional */
    ['Quiero cita con Laura el lunes', BENALMADENA, { suNombre: 'Laura Gómez' }, 6],
    ['Prefiero a Laura', BENALMADENA, { suNombre: 'Laura Gómez' }, 6],
    /* los días y los meses van con mayúscula en inglés: no son un apellido */
    ['Can I book with Katy Monday morning?', BENALMADENA, {}, 4],
    ['With Katy January 4th, please', BENALMADENA, {}, 4],
    /* lo que pasó, detrás: pide ir con ella */
    ['Quiero ir con Katy como la última vez', BENALMADENA, {}, 4],
    /* con mayúscula, el nombre que también es una palabra sí es ella */
    ['Con Rosa, por favor', [...BENALMADENA, { id: 10, nombre: 'Rosa Martin' }], {}, 10],
  ] as Array<[string, Array<{ id: number; nombre: string }>, Record<string, unknown>, number]>)(
    '«%s» nombra al %#',
    (texto, lista, delChat, id) => {
      expect(profesionalNombrado(texto, lista, ['Glow Benalmádena', 'Demo Playa'], delChat)?.id).toBe(id);
    },
  );
});

describe('leValeOtroProfesional', () => {
  it.each([
    ['Con Katy o con quien sea', true],
    ['Me da igual quién', true],
    ['Antes iba con Katy, ahora quiero probar con otra', true],
    ['Anyone is fine', true],
    /* no quedó contenta, o la que nombra no está */
    ['La última vez fui con Katy. No me gustó cómo me dejó las uñas.', true],
    ['Katy está de vacaciones, ¿quién más hace manicura?', true],
    ['Katy is on holiday, who else can do it?', true],
    ['Me atendió Katy. No quiero repetir', true],
    ['Katy me dejó mal las uñas, nunca más', true],
    ['Con Katy Alvarez a las 12:30', false],
    ['¿Tienes otro hueco con Katy?', false],
    ['No quiero a nadie más que a Katy', false],
  ])('«%s» → %s', (texto, esperado) => {
    expect(leValeOtroProfesional(texto)).toBe(esperado);
  });
});

describe('formasDeLosNombres', () => {
  it('el nombre entero y el de pila; dos Lauras, «laura» es las dos', () => {
    expect(
      Object.fromEntries(
        formasDeLosNombres(['Katy Alvarez', 'Laura Perez', 'Laura Galvis', 'Francesca D.', 'Valentina Sa...', 'Ana']),
      ),
    ).toEqual({
      'katy alvarez': ['Katy Alvarez'],
      katy: ['Katy Alvarez'],
      'laura perez': ['Laura Perez'],
      laura: ['Laura Perez', 'Laura Galvis'],
      'laura galvis': ['Laura Galvis'],
      'francesca d': ['Francesca D.'],
      francesca: ['Francesca D.'],
      'valentina sa': ['Valentina Sa...'],
      valentina: ['Valentina Sa...'],
      ana: ['Ana'],
    });
  });

  /* Revisión de da727bb: «María José no tiene hueco» o «con María López»
     no se veían como el nombre de María José López Ruiz. */
  it('con tres palabras o más, también el de pila con cada una de las demás', () => {
    expect(
      Object.fromEntries(formasDeLosNombres(['María José López Ruiz', 'Ana M. Gil Sanz'])),
    ).toEqual({
      'maria jose lopez ruiz': ['María José López Ruiz'],
      maria: ['María José López Ruiz'],
      'maria jose': ['María José López Ruiz'],
      'maria lopez': ['María José López Ruiz'],
      'maria ruiz': ['María José López Ruiz'],
      /* La inicial abreviada no hace forma. */
      'ana m gil sanz': ['Ana M. Gil Sanz'],
      ana: ['Ana M. Gil Sanz'],
      'ana gil': ['Ana M. Gil Sanz'],
      'ana sanz': ['Ana M. Gil Sanz'],
    });
  });
});
