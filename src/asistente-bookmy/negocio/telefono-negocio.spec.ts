import {
  formasEnCifras,
  prefijoEnCifras,
  telefonoParaGuardar,
} from './telefono-negocio';

describe('teléfonos del asistente del negocio · el prefijo del país', () => {
  it.each([
    ['+34', '34'],
    ['34', '34'],
    ['0034', '34'],
    ['+57', '57'],
    ['+1 809', '1809'],
    ['', null],
    [null, null],
    ['+12345', null],
  ])('«%s» → %s', (codigo, prefijo) => {
    expect(prefijoEnCifras(codigo)).toBe(prefijo);
  });
});

describe('teléfonos del asistente del negocio · las formas en que puede estar guardado', () => {
  it('España: escrito sin prefijo, también con el +34 (como se guardan en la base)', () => {
    expect(formasEnCifras('611 000 105', '34')).toEqual([
      '611000105',
      '34611000105',
      '0034611000105',
    ]);
  });

  it('España: escrito con el prefijo, también sin él', () => {
    for (const texto of ['+34 612 345 678', '0034612345678', '34612345678']) {
      expect(formasEnCifras(texto, '34')).toEqual(
        expect.arrayContaining(['612345678', '34612345678']),
      );
    }
  });

  it('Colombia: 10 cifras, con y sin el +57', () => {
    expect(formasEnCifras('300 123 4567', '57')).toEqual(
      expect.arrayContaining(['3001234567', '573001234567']),
    );
    expect(formasEnCifras('+57 300 123 4567', '57')).toEqual(
      expect.arrayContaining(['3001234567', '573001234567']),
    );
  });

  it('un número de otro país conocido se reconoce aunque la empresa sea de otro', () => {
    expect(formasEnCifras('+57 300 123 4567', '34')).toEqual(
      expect.arrayContaining(['3001234567', '573001234567']),
    );
  });

  it('un número nacional que no tiene el largo del país no se inventa con prefijo', () => {
    /* 8 cifras en una empresa de España: no es un móvil español */
    expect(formasEnCifras('61100010', '34')).toEqual(['61100010']);
  });

  it('VS-06: sin prefijo y con 10 cifras, también con el +34 (así están los clientes demo: +34 y 10 cifras)', () => {
    expect(formasEnCifras('600 100 4009', '34')).toEqual([
      '6001004009',
      '346001004009',
      '00346001004009',
    ]);
    /* Lo guardado (+346001004009) da también las cifras escritas. */
    expect(formasEnCifras('+346001004009', '34')).toEqual(
      expect.arrayContaining(['6001004009', '346001004009']),
    );
  });

  it('VS-06: con el prefijo de la empresa sin «+» («34 600 100 4009»), también sin él', () => {
    expect(formasEnCifras('34 600 100 4009', '34')).toEqual(
      expect.arrayContaining(['346001004009', '6001004009']),
    );
  });

  it('sin prefijo de la empresa, solo lo escrito', () => {
    expect(formasEnCifras('611 000 105', null)).toEqual(['611000105']);
  });

  it.each(['105', '600 111', '+34 6001', 'abc', ''])(
    'un trozo («%s») no da ninguna forma: nunca se busca por trozos',
    (texto) => {
      expect(formasEnCifras(texto, '34')).toEqual([]);
    },
  );

  it('más de 15 cifras no es un teléfono', () => {
    expect(formasEnCifras('1234567890123456', '34')).toEqual([]);
  });
});

describe('teléfonos del asistente del negocio · cómo se guarda en el alta', () => {
  it('como el alta a mano del panel: tal cual se escribió, sin espacios de más', () => {
    expect(telefonoParaGuardar('  +34  611 000 105 ')).toBe('+34 611 000 105');
    expect(telefonoParaGuardar('611000105')).toBe('611000105');
    expect(telefonoParaGuardar('(611) 000-105')).toBe('(611) 000-105');
  });

  it('si así no cabe en la columna (20), sin separadores', () => {
    expect(telefonoParaGuardar('+57 (300) - 123 - 45 - 67')).toBe(
      '+573001234567',
    );
  });

  it.each(['600 12', 'llámame', '611 000 105 ext 2', ''])(
    '«%s» no es un teléfono entero: null',
    (texto) => {
      expect(telefonoParaGuardar(texto)).toBeNull();
    },
  );
});
