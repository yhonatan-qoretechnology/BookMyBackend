import {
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

describe('leValeOtroProfesional', () => {
  it.each([
    ['Con Katy o con quien sea', true],
    ['Me da igual quién', true],
    ['Antes iba con Katy, ahora quiero probar con otra', true],
    ['Anyone is fine', true],
    ['Con Katy Alvarez a las 12:30', false],
    ['¿Tienes otro hueco con Katy?', false],
  ])('«%s» → %s', (texto, esperado) => {
    expect(leValeOtroProfesional(texto)).toBe(esperado);
  });
});
