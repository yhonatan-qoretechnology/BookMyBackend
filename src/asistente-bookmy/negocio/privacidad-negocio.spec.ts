import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_REGEX,
} from '../../auth/common/validators/password.decorator';
import {
  contactoEnmascarado,
  contactosConocidosNegocio,
  contactosEnElTexto,
  contrasenaFuerte,
  emailCompleto,
  enmascararEmail,
  enmascararTelefono,
  formasDelTelefono,
  sinContactosCompletos,
  telefonoCompleto,
} from './privacidad-negocio';

describe('privacidad del asistente del negocio · contacto enmascarado', () => {
  it('del teléfono solo quedan las tres últimas cifras', () => {
    expect(enmascararTelefono('+34 600 123 678')).toBe('…678');
    expect(enmascararTelefono('612')).toBeNull();
    expect(enmascararTelefono(null)).toBeNull();
  });

  it('del email, la primera letra y el dominio', () => {
    expect(enmascararEmail('ana.lopez@gmail.com')).toBe('a***@gmail.com');
    expect(enmascararEmail('sin-arroba')).toBeNull();
    expect(enmascararEmail('@gmail.com')).toBeNull();
  });

  it('el contacto junta los dos, sin ningún dato entero', () => {
    const contacto = contactoEnmascarado('600123678', 'ana.lopez@gmail.com');
    expect(contacto).toBe('…678 · a***@gmail.com');
    expect(contacto).not.toContain('600123678');
    expect(contacto).not.toContain('ana.lopez');
    expect(contactoEnmascarado(null, null)).toBeNull();
  });
});

describe('privacidad del asistente del negocio · email y teléfono completos', () => {
  it('un email entero, en minúsculas; un trozo no', () => {
    expect(emailCompleto('  Ana.Lopez@Gmail.com ')).toBe('ana.lopez@gmail.com');
    expect(emailCompleto('ana@gmail')).toBeNull();
    expect(emailCompleto('ana@')).toBeNull();
    expect(emailCompleto('ana lopez@gmail.com')).toBeNull();
  });

  it('un teléfono de 7 a 15 cifras; con letras o más corto, no', () => {
    expect(telefonoCompleto('+34 600-123.678')).toBe('+34600123678');
    expect(telefonoCompleto('(601) 2345678')).toBe('6012345678');
    expect(telefonoCompleto('123456')).toBeNull();
    expect(telefonoCompleto('600 12x 678')).toBeNull();
    expect(telefonoCompleto('1234567890123456')).toBeNull();
  });

  it('las formas de un teléfono son todas enteras (nunca un trozo)', () => {
    expect(formasDelTelefono('+34 600 123 678')).toEqual([
      '+34 600 123 678',
      '+34600123678',
      '34600123678',
    ]);
    expect(formasDelTelefono('600')).toEqual([]);
  });
});

/* CA-03: el texto no repite completos el teléfono ni el email de un cliente. */
describe('privacidad del asistente del negocio · contactos completos en el texto', () => {
  const IRENE = {
    telefono: '600 431 201',
    email: 'irene.prueba.modelo@example.com',
  };

  it('los del alta salen enmascarados, como en las tarjetas', () => {
    expect(
      sinContactosCompletos(
        'Puedo dar de alta a Irene Prueba Modelo con el teléfono 600 431 201 y el email irene.prueba.modelo@example.com. ¿La doy de alta?',
        [IRENE],
      ),
    ).toBe(
      'Puedo dar de alta a Irene Prueba Modelo con el teléfono …201 y el email i***@example.com. ¿La doy de alta?',
    );
    expect(
      sinContactosCompletos(
        '¿Confirmas darla de alta con el teléfono 600 431 202 y el email ines.prueba.modelo@example.com?',
        [{ telefono: '+34600431202', email: 'ines.prueba.modelo@example.com' }],
        '34',
      ),
    ).toBe(
      '¿Confirmas darla de alta con el teléfono …202 y el email i***@example.com?',
    );
  });

  it('el teléfono, con o sin espacios, puntos, guiones y prefijo; el email, sin mirar mayúsculas', () => {
    for (const escrito of [
      '600 431 201',
      '600431201',
      '600-431-201',
      '600.431.201',
      '+34 600 431 201',
      '+34600431201',
      '0034 600 431 201',
      '34 600 431 201',
      '(+34) 600 431 201',
      '60 043 12 01',
    ]) {
      expect([
        escrito,
        sinContactosCompletos(`Tel: ${escrito}.`, [IRENE]),
      ]).toEqual([escrito, 'Tel: …201.']);
    }
    /* guardado con prefijo y escrito sin él */
    expect(
      sinContactosCompletos('Su teléfono es 611 000 105.', [
        { telefono: '+34 611 000 105' },
      ]),
    ).toBe('Su teléfono es …105.');
    expect(
      sinContactosCompletos(
        'Escríbele a Irene.Prueba.Modelo@Example.COM hoy.',
        [IRENE],
      ),
    ).toBe('Escríbele a I***@Example.COM hoy.');
  });

  it('ningún otro número ni otro email cambia', () => {
    for (const texto of [
      'El tratamiento cuesta 1.500.000 COP; mañana 23/12/2026 a las 10:00 (cita 917).',
      'El email del negocio es hola@bookmy.es y su teléfono 900 123 456.',
      'Su cuenta es mariana.irene.prueba.modelo@example.com o irene.prueba.modelo@example.com.co.',
      'Otro número: 1600431201 y 6004312019.',
    ]) {
      expect([texto, sinContactosCompletos(texto, [IRENE])]).toEqual([
        texto,
        texto,
      ]);
    }
    expect(sinContactosCompletos('Tel: 600 431 201.', [])).toBe(
      'Tel: 600 431 201.',
    );
    expect(
      sinContactosCompletos('Tel: 600 431 201.', [
        { telefono: '612', email: 'sin-arroba' },
        null,
      ]),
    ).toBe('Tel: 600 431 201.');
  });

  it('contactosEnElTexto: los que escribió el dueño, nunca un precio, una fecha o una hora', () => {
    expect(
      contactosEnElTexto(
        'Da de alta a Carmen Díaz, teléfono 611 000 105, email carmen.diaz.nueva@example.com',
      ),
    ).toEqual([
      { email: 'carmen.diaz.nueva@example.com' },
      { telefono: '611 000 105' },
    ]);
    expect(
      contactosEnElTexto(
        'Laura Prueba, +34 600 123 987, Laura.Prueba.Otra@example.com.',
      ),
    ).toEqual([
      { email: 'laura.prueba.otra@example.com' },
      { telefono: '+34 600 123 987' },
    ]);
    expect(
      contactosEnElTexto('Laura 600123987 y su móvil 600.431.201'),
    ).toEqual([{ telefono: '600123987' }, { telefono: '600.431.201' }]);
    for (const texto of [
      'Cobra 1.500.000 COP el 22/12/2026 a las 10:00, cita 917.',
      'El total es 150000 € y el bono 2.500.000.',
      'Mi número de la suerte es 1.234.567 €.',
      'En el hotel 2026-12-22 a las 9.',
      null,
    ]) {
      expect([texto, contactosEnElTexto(texto)]).toEqual([texto, []]);
    }
  });

  it('teléfonos con el prefijo de otro país, también sin «+» conocido (RT-04, VS-05)', () => {
    const casos: Array<[string, string, string]> = [
      ['+44 7700 900123', 'Tel: +44 7700 900123.', 'Tel: …123.'],
      ['+44 7700 900123', 'Tel: +447700900123.', 'Tel: …123.'],
      ['+44 7700 900123', 'Tel: 0044 7700 900123.', 'Tel: …123.'],
      ['+58 412 1234567', 'Tel: +584121234567.', 'Tel: …567.'],
      ['+351912345678', 'Tel: +351 912 345 678.', 'Tel: …678.'],
      ['+33612345678', 'Tel: +33 6 12 34 56 78.', 'Tel: …678.'],
      ['+15551234567', 'Tel: +1 (555) 123-4567.', 'Tel: …567.'],
      ['+14155550100', 'Tel: +1 415 555 0100.', 'Tel: …100.'],
      ['+525512345678', 'Tel: +52 55 1234 5678.', 'Tel: …678.'],
      ['+593991234567', 'Tel: +593 99 123 4567.', 'Tel: …567.'],
      [
        '+346001004009',
        'He encontrado a Pablo Marin con el teléfono +346001004009',
        'He encontrado a Pablo Marin con el teléfono …009',
      ],
      ['+57 300 123 4567', 'Tel: +57 (300) 123 4567.', 'Tel: …567.'],
    ];
    for (const [guardado, texto, sale] of casos) {
      expect([
        guardado,
        texto,
        sinContactosCompletos(texto, [{ telefono: guardado }]),
      ]).toEqual([guardado, texto, sale]);
    }
    /* Con el prefijo de la empresa: guardado sin él y escrito con él. */
    expect(
      sinContactosCompletos(
        'Tel: +58 412 123 4567.',
        [{ telefono: '4121234567' }],
        '58',
      ),
    ).toBe('Tel: …567.');
  });

  it('teléfonos con otros separadores: varios espacios, rayas, barras, paréntesis o un salto de línea (RT-04)', () => {
    for (const escrito of [
      '611  000  105',
      '611 – 000 – 105',
      '611/000/105',
      '611 000\n105',
      '(611) 000 105',
    ]) {
      expect([
        escrito,
        sinContactosCompletos(`Tel: ${escrito}.`, [{ telefono: '611000105' }]),
      ]).toEqual([escrito, 'Tel: …105.']);
    }
    /* El paréntesis de alrededor se queda; dos números seguidos, cada uno. */
    expect(
      sinContactosCompletos(
        'Irene (600 431 201) y Luis 600 431 201 - 611 000 105.',
        [{ telefono: '600431201' }, { telefono: '611 000 105' }],
      ),
    ).toBe('Irene (…201) y Luis …201 - …105.');
    /* Nunca un trozo de otro número ni una fecha. */
    for (const texto of [
      'Pedido 61100010599 y cita 23/12/2026.',
      'Otro: 1611000105.',
    ]) {
      expect(sinContactosCompletos(texto, [{ telefono: '611000105' }])).toBe(
        texto,
      );
    }
  });

  it('contactosEnElTexto: sin palabra de teléfono ni prefijo, solo con forma de móvil o fijo de España o Colombia (RT-05)', () => {
    for (const texto of [
      'Apúntale en la nota su cédula 1020304050',
      'El NIT 900.123.456-7 es el de la empresa.',
      'El pedido 1234567890 llegó.',
      'El número de pedido 1234567890 llegó.',
      'Factura 600123456.',
      'mueve la del 2026-12-23 10:30 al jueves',
      'tiene libres a las 10 11 12 13 14',
      'el teléfono del local es 912 345 678',
      'mi móvil es 600 111 222',
    ]) {
      expect([texto, contactosEnElTexto(texto)]).toEqual([texto, []]);
    }
    expect(contactosEnElTexto('Busca a la clienta 611.000.105')).toEqual([
      { telefono: '611.000.105' },
    ]);
    expect(contactosEnElTexto('Busca 3001234567 o 6012345678')).toEqual([
      { telefono: '3001234567' },
      { telefono: '6012345678' },
    ]);
    expect(contactosEnElTexto('Su teléfono +44 7700 900123')).toEqual([
      { telefono: '+44 7700 900123' },
    ]);
  });

  it('contactosEnElTexto: el email sin los asteriscos, rayas o comillas de alrededor (RT-04)', () => {
    expect(contactosEnElTexto('Su whatsapp es *ana@x.es*')).toEqual([
      { email: 'ana@x.es' },
    ]);
    expect(
      contactosEnElTexto('Escríbele a _ana_lopez@x.es_ o a `luis@x.es`.'),
    ).toEqual([{ email: 'ana_lopez@x.es' }, { email: 'luis@x.es' }]);
    expect(
      sinContactosCompletos(
        'Su email es ana@x.es y su teléfono 611.000.105.',
        contactosConocidosNegocio({
          mensajes: [
            'Su whatsapp es *ana@x.es*',
            'Busca a la clienta 611.000.105',
          ],
        }),
      ),
    ).toBe('Su email es a***@x.es y su teléfono …105.');
  });

  it('contactosConocidosNegocio: los de sus mensajes, las altas y las herramientas', () => {
    const contactos = contactosConocidosNegocio({
      mensajes: ['Busca a Marta, teléfono 611 222 333', null],
      altas: [IRENE, null],
      argumentos: [
        { texto: 'marta.r@example.com' },
        { nombre: 'Luis', telefono: '+34 699 000 111', email: 'luis@x.es' },
        { texto: 'Marta' },
        null,
      ],
    });
    expect(
      sinContactosCompletos(
        'Marta (611 222 333, marta.r@example.com), Irene (600 431 201) y Luis (699 000 111, luis@x.es).',
        contactos,
      ),
    ).toBe(
      'Marta (…333, m***@example.com), Irene (…201) y Luis (…111, l***@x.es).',
    );
  });
});

describe('privacidad del asistente del negocio · contraseña del alta', () => {
  it('cumple la política de Bookmy (mayúscula, minúscula, cifra y símbolo)', () => {
    for (let i = 0; i < 200; i++) {
      const c = contrasenaFuerte();
      expect(c).toHaveLength(20);
      expect(PASSWORD_REGEX.test(c)).toBe(true);
      expect(c).toMatch(/[A-Z]/);
      expect(c).toMatch(/[a-z]/);
      expect(c).toMatch(/\d/);
      expect(c).toMatch(/[^A-Za-z0-9]/);
    }
  });

  it('nunca se repite y respeta los límites de largo', () => {
    const vistas = new Set(
      Array.from({ length: 500 }, () => contrasenaFuerte()),
    );
    expect(vistas.size).toBe(500);
    expect(contrasenaFuerte(3)).toHaveLength(12);
    expect(contrasenaFuerte(500)).toHaveLength(PASSWORD_MAX_LENGTH);
  });
});
