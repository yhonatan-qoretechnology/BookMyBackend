import {
  distanciaLegible,
  estadoDeCita,
  fechaLarga,
  fechaRelativa,
  formatearPrecio,
  idiomaClaro,
  idiomaDelTexto,
  metrosMostrados,
  pareceDeOtroIdioma,
  pareceEnPortugues,
  textoPlano,
  unirListas,
} from './formato';
import { resumenSemanal } from './horario';
import { contextoVacio, notaDeContexto, recortarHistorial } from './memoria';

describe('formato', () => {
  it('escribe precios como en el chat', () => {
    expect(formatearPrecio(25, 'EUR').replace(/\s/g, ' ')).toBe('25 €');
    expect(formatearPrecio(33.5, 'EUR').replace(/\s/g, ' ')).toBe('33,50 €');
    expect(formatearPrecio(45000, 'COP').replace(/\s/g, ' ')).toMatch(/45\.000/);
  });

  it('escribe fechas en lenguaje natural', () => {
    expect(fechaLarga('2026-11-27')).toBe('viernes 27 de noviembre');
    expect(fechaRelativa('2026-11-23', '2026-11-23')).toBe('hoy');
    expect(fechaRelativa('2026-11-24', '2026-11-23')).toBe('mañana');
    expect(fechaRelativa('2026-11-27', '2026-11-23')).toBe('el viernes 27');
    expect(fechaRelativa('2026-12-15', '2026-11-23')).toBe('el martes 15 de diciembre');
  });

  it('quita el markdown que se le escape al modelo', () => {
    expect(textoPlano('**¡Hecho!** Te espero:\n- el *viernes*\n\n\n\n## Gracias')).toBe('¡Hecho! Te espero:\nel viernes\n\nGracias');
  });

  /* RS-04: los asteriscos de un contacto enmascarado no son negrita. */
  it('un contacto enmascarado no pierde sus asteriscos', () => {
    /* una máscara sola */
    expect(textoPlano('Su email es e***@bookmydemo.es.')).toBe(
      'Su email es e***@bookmydemo.es.',
    );
    /* dos máscaras en el mismo texto */
    expect(
      textoPlano(
        'Contacto: …006 · e***@bookmydemo.es y …007 · d***@bookmydemo.es',
      ),
    ).toBe('Contacto: …006 · e***@bookmydemo.es y …007 · d***@bookmydemo.es');
    /* una máscara en negrita: se quita la negrita, no la máscara */
    expect(
      textoPlano('Tiene teléfono …006 y email **e***@bookmydemo.es**.'),
    ).toBe('Tiene teléfono …006 y email e***@bookmydemo.es.');
    expect(
      textoPlano('**e***@bookmydemo.es** y **d***@bookmydemo.es**'),
    ).toBe('e***@bookmydemo.es y d***@bookmydemo.es');
    expect(textoPlano('Elige: **Ana López** (a***@gmail.com) o **Ana Ruiz**.')).toBe(
      'Elige: Ana López (a***@gmail.com) o Ana Ruiz.',
    );
  });

  it('la negrita de siempre se sigue quitando (también con cursiva o entre signos)', () => {
    expect(textoPlano('***Hola*** y **Ana**, *viernes*')).toBe(
      'Hola y Ana, viernes',
    );
    expect(textoPlano('(**nota**) «**Corte**» ¿**Te va bien**?')).toBe(
      '(nota) «Corte» ¿Te va bien?',
    );
    expect(textoPlano('** Ana **')).toBe('Ana');
    expect(textoPlano('Total: **25 €**.\nHora: **10:00**')).toBe(
      'Total: 25 €.\nHora: 10:00',
    );
  });

  /* RT-06: la negrita pegada a otro signo también se quita. */
  it('la negrita pegada a dos puntos, cifras, emojis, «€», «%», «h», «→», «·» o «|», y la que cruza un salto de línea', () => {
    const casos: Array<[string, string]> = [
      ['Total:**25 €**', 'Total:25 €'],
      ['Son **25**€ en total.', 'Son 25€ en total.'],
      ['✅**Listo**, reservado.', '✅Listo, reservado.'],
      ['**Listo**✅', 'Listo✅'],
      ['1.**Corte** de pelo', '1.Corte de pelo'],
      ['Hora:**10:30**', 'Hora:10:30'],
      ['Descuento del **20**%', 'Descuento del 20%'],
      ['Son las **10:30**h', 'Son las 10:30h'],
      ['Elena·**10:30**', 'Elena·10:30'],
      ['→**Ana**', '→Ana'],
      ['**Corte**|**Tinte**', 'Corte|Tinte'],
      ['**Ana\nLópez**', 'Ana\nLópez'],
      ['Hola ** Ana ** adiós', 'Hola Ana adiós'],
    ];
    for (const [texto, sale] of casos) {
      expect([texto, textoPlano(texto)]).toEqual([texto, sale]);
    }
    /* Las máscaras, igual: pegadas a la negrita o a otro signo. */
    expect(textoPlano('**a***@x.es** y **b***@y.es**')).toBe(
      'a***@x.es y b***@y.es',
    );
    expect(textoPlano('Email:**a***@x.es**|…678')).toBe('Email:a***@x.es|…678');
    /* Una negrita sin cerrar en su línea no se come la de la línea siguiente. */
    expect(textoPlano('Nota **importante\nHora: **10:00**')).toBe(
      'Nota **importante\nHora: 10:00',
    );
  });
});

describe('memoria', () => {
  it('el historial que se manda al modelo empieza siempre por el usuario', () => {
    const r = recortarHistorial([
      { rol: 'assistant', texto: 'Hola' },
      { rol: 'user', texto: 'Quiero uñas' },
      { rol: 'assistant', texto: '¿Cuándo?' },
    ]);
    expect(r[0].rol).toBe('user');
    expect(r).toHaveLength(2);
  });

  it('respeta el presupuesto de mensajes', () => {
    const muchos: Array<{ rol: 'user' | 'assistant'; texto: string }> = Array.from({ length: 40 }, (_, i) => ({ rol: i % 2 ? 'assistant' : 'user', texto: `m${i}` }));
    const r = recortarHistorial(muchos, 10);
    expect(r.length).toBeLessThanOrEqual(10);
    expect(r[r.length - 1].texto).toBe('m39');
  });

  it('la nota de contexto lleva lo que hay sobre la mesa', () => {
    const ctx = contextoVacio();
    ctx.huecos = [
      {
        ref: 'h1',
        sedeId: 3,
        sede: 'Estudio Aura',
        dia: '2026-11-27',
        hora: '16:30',
        profesionalId: 10,
        profesional: 'Andrea',
        tramos: [
          {
            servicioId: 1,
            servicio: 'Manicura semipermanente',
            profesionalId: 10,
            profesional: 'Andrea',
            inicio: '2026-11-27T15:30:00.000Z',
            fin: '2026-11-27T16:30:00.000Z',
            duracion: 60,
            importe: 25,
            moneda: 'EUR',
          },
        ],
      },
    ];
    ctx.propuesta = {
      ref: 'p2',
      tipo: 'RESERVA',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00.000Z',
      sede: 'Estudio Aura',
      dia: '2026-11-27',
      hora: '16:30',
      tramos: ctx.huecos[0].tramos,
    };
    const nota = notaDeContexto(ctx, {
      ahora: new Date('2026-11-23T14:30:00Z'),
      zona: 'Europe/Madrid',
      modoPrueba: true,
      indicaciones: 'Esta semana, 10 % en pedicura.',
    });
    expect(nota).toContain('h1 = el viernes 27 a las 16:30 con Andrea');
    expect(nota).toContain('Propuesta pendiente p2');
    expect(nota).toContain('MODO PRUEBA');
    expect(nota).toContain('10 % en pedicura');
    expect(nota).toContain('15:30');
  });
});

describe('textos de las tarjetas en el idioma de la app', () => {
  it('el estado de una cita, legible y no el enum', () => {
    expect(estadoDeCita('CONFIRMED')).toBe('Confirmada');
    expect(estadoDeCita('PENDING', 'en')).toBe('Pending');
    expect(estadoDeCita('NO_SHOW', 'en')).toBe('No-show');
    expect(estadoDeCita('OTRO')).toBe('OTRO');
  });

  it('la distancia, con la coma o el punto de cada idioma', () => {
    expect(distanciaLegible(2.43)).toBe('2,4 km');
    expect(distanciaLegible(2.43, 'en')).toBe('2.4 km');
    expect(distanciaLegible(0.34, 'en')).toBe('350 m');
    expect(distanciaLegible(14.6)).toBe('15 km');
  });

  it('se ordena con la misma distancia redondeada que se enseña', () => {
    /* 340 m y 360 m se ven igual («350 m»); 380 m ya es «400 m». */
    expect(metrosMostrados(0.34)).toBe(metrosMostrados(0.36));
    expect(metrosMostrados(0.34)).toBeLessThan(metrosMostrados(0.38));
    expect(metrosMostrados(0.01)).toBe(50);
    expect(metrosMostrados(2.43)).toBe(2400);
    expect(metrosMostrados(14.6)).toBe(15000);
  });

  it('el horario de la semana, en inglés para una cuenta en inglés', () => {
    const filas = [1, 2, 3, 4, 5].map((d) => ({
      diaSemana: d,
      horaApertura: '09:00',
      horaCierre: '20:00',
      activo: true,
    }));
    expect(resumenSemanal(filas, null)).toBe(
      'lun 09:00–20:00 · mar 09:00–20:00 · mié 09:00–20:00 · jue 09:00–20:00 · vie 09:00–20:00 · sáb cerrado · dom cerrado',
    );
    expect(resumenSemanal(filas, null, 'en')).toBe(
      'Mon 09:00–20:00 · Tue 09:00–20:00 · Wed 09:00–20:00 · Thu 09:00–20:00 · Fri 09:00–20:00 · Sat closed · Sun closed',
    );
  });
});

describe('idiomaDelTexto', () => {
  it('reconoce el idioma en que escribe, si se ve claro', () => {
    expect(idiomaDelTexto('¿Cuándo es mi próxima cita?')).toBe('es');
    expect(idiomaDelTexto('Hola')).toBe('es');
    expect(idiomaDelTexto('When is my next appointment?')).toBe('en');
    expect(idiomaDelTexto("I'd like a haircut tomorrow")).toBe('en');
  });

  it('si no se ve claro, null (se usa el de su app)', () => {
    expect(idiomaDelTexto('Confirmar')).toBeNull();
    expect(idiomaDelTexto('ok')).toBeNull();
    expect(idiomaDelTexto('Andrea')).toBeNull();
    expect(idiomaDelTexto('')).toBeNull();
  });
});

describe('idiomaClaro', () => {
  it('solo con dos palabras de ventaja: una sola palabra no cambia el idioma', () => {
    expect(idiomaClaro('Can you find me a haircut for tomorrow?')).toBe('en');
    expect(idiomaClaro('¿Tenéis hueco para manicura el viernes?')).toBe('es');
    expect(idiomaClaro('thanks')).toBeNull();
    expect(idiomaClaro('Vale')).toBeNull();
    expect(idiomaClaro('Hola, can you?')).toBeNull();
  });

  it('las palabras de pedir, añadir o cancelar cuentan (sin leer mal el español)', () => {
    expect(idiomaClaro('Also add a relaxing massage')).toBe('en');
    expect(idiomaClaro('Monday morning works for me')).toBe('en');
    expect(idiomaClaro('Please cancel my haircut appointment on Monday.')).toBe(
      'en',
    );
    expect(idiomaClaro('Is there a spa near me?')).toBe('en');
    expect(idiomaClaro('Añádeme también una manicura')).toBe('es');
    expect(idiomaClaro('Sí, a las 10')).toBe('es');
    /* Un nombre de negocio en inglés no hace inglés el mensaje. */
    expect(idiomaClaro('El Barber Shop de la calle Larios')).toBe('es');
    expect(idiomaClaro('Busca Nails Factory')).toBeNull();
    expect(idiomaClaro('Quiero un haircut')).toBeNull();
    /* Un nombre de servicio en español no hace español una respuesta en inglés. */
    expect(
      idiomaClaro(
        'Your Manicura semipermanente con esmalte de gel is booked for Monday at 10:30.',
      ),
    ).toBe('en');
  });
});

describe('el portugués', () => {
  /* Comparte «de», «para», «corte» o «tarde» con el español: contadas,
     esas palabras lo hacían español. */
  it('con dos palabras o más que solo son del portugués, no es de ningún idioma claro', () => {
    for (const texto of [
      'Olá, quero marcar um corte de cabelo para amanhã de manhã',
      'Olá, queria marcar um corte amanhã de manhã',
      'Oi, tem horário para unhas hoje à tarde?',
      'Bom dia, gostaria de marcar uma manicure para sexta',
      'Quero cancelar a minha marcação',
      'Olá, tudo bem?',
    ]) {
      expect([texto, pareceEnPortugues(texto)]).toEqual([texto, true]);
      expect([texto, idiomaClaro(texto)]).toEqual([texto, null]);
    }
  });

  it('una sola palabra no basta, y el español y el inglés no lo parecen', () => {
    for (const texto of [
      'Obrigado!',
      'Um, can I book a haircut for tomorrow?',
      'Quiero un corte mañana por la tarde con Lucía',
      '¿Podemos cambiar la cita del viernes a las 10:00?',
      'Mi correo es lucia@ejemplo.com, ¿me mandas la reserva?',
      'Can you find me a haircut for tomorrow?',
      null,
    ]) {
      expect([texto, pareceEnPortugues(texto)]).toEqual([texto, false]);
    }
    expect(
      idiomaClaro('¿Podemos cambiar la cita del viernes a las 10:00?'),
    ).toBe('es');
  });
});

describe('el francés, el italiano, el alemán y el neerlandés', () => {
  /* «Je voudrais un rendez-vous de coiffure» lleva «un» y «de»: contadas,
     lo hacían español. Sus propias palabras dicen que es otro idioma. */
  it('con dos palabras distintas que solo son de esos idiomas, no es de ningún idioma claro', () => {
    for (const texto of [
      'Je voudrais un rendez-vous de coiffure demain matin',
      'Bonjour, je voudrais une coupe de cheveux demain à 10h',
      'Ciao, vorrei prenotare un taglio di capelli per domani',
      'Hallo, ich möchte morgen einen Haarschnitt buchen',
      'Ik wil graag een afspraak bij de kapper',
    ]) {
      expect([texto, pareceDeOtroIdioma(texto)]).toEqual([texto, true]);
      expect([texto, idiomaClaro(texto)]).toEqual([texto, null]);
    }
  });

  it('una sola no basta, y lo escrito en español o en inglés no lo parece', () => {
    for (const texto of [
      'Merci',
      'Gracias, ciao',
      'Quiero un corte mañana por la tarde con Lucía',
      'Quiero balayage, keratina y botox capilar',
      'Can you find me a haircut for tomorrow?',
      'Reserva en Coiffure Marbella para el sábado',
      null,
    ]) {
      expect([texto, pareceDeOtroIdioma(texto)]).toEqual([texto, false]);
    }
    expect(idiomaClaro('Quiero balayage, keratina y botox capilar')).toBe('es');
  });
});

describe('unirListas', () => {
  /* Textos reales del chat (de las pruebas con el modelo). */
  it('una lista de horas va en una frase (es y en)', () => {
    expect(
      unirListas(
        'Para el lunes 21 de diciembre, en Demo Centro, tienes las siguientes disponibilidades para el servicio de "Color y mechas":\n\n09:00 con Lucia Fernandez  \n10:30 con Lucia Fernandez  \n12:00 con Lucia Fernandez  \n13:30 con Lucia Fernandez  \n\n¿Cuál de estas horas prefieres?',
      ),
    ).toBe(
      'Para el lunes 21 de diciembre, en Demo Centro, tienes las siguientes disponibilidades para el servicio de "Color y mechas": 09:00 con Lucia Fernandez, 10:30 con Lucia Fernandez, 12:00 con Lucia Fernandez y 13:30 con Lucia Fernandez.\n\n¿Cuál de estas horas prefieres?',
    );
    expect(
      unirListas(
        'For a haircut at Demo Playa on Friday, December 18, you have the following available times:\n09:00\n10:30\n12:00\n13:30\n\nWhich one would you like to choose?',
      ),
    ).toBe(
      'For a haircut at Demo Playa on Friday, December 18, you have the following available times: 09:00, 10:30, 12:00 and 13:30.\n\nWhich one would you like to choose?',
    );
  });

  it('una carta de servicios, también', () => {
    expect(
      unirListas(
        'En Demo Playa ofrecen los siguientes servicios:\nCorte de pelo: 18 € (30 min)\nManicura semipermanente: 25 € (45 min)\nPedicura spa: 30 € (50 min)\n\n¿Cuál de estos servicios te interesa?',
      ),
    ).toBe(
      'En Demo Playa ofrecen los siguientes servicios: Corte de pelo: 18 € (30 min), Manicura semipermanente: 25 € (45 min) y Pedicura spa: 30 € (50 min).\n\n¿Cuál de estos servicios te interesa?',
    );
  });

  it('la ficha de un negocio: el bloque con la dirección no se toca; el horario sí se une', () => {
    const ficha =
      'Aquí tienes la ficha de Demo Centro:\nNombre: Demo Centro\nNegocio: Bookmy Free Demo\nDirección: Calle Larios 5, Málaga\nTeléfono: +34600100210\nHorario: \nLunes a Viernes: 09:00–20:00\nSábado: 10:00–14:00\nDomingo: Cerrado\n\nSi quieres reservar, ¡dímelo!';
    expect(unirListas(ficha)).toBe(
      'Aquí tienes la ficha de Demo Centro:\nNombre: Demo Centro\nNegocio: Bookmy Free Demo\nDirección: Calle Larios 5, Málaga\nTeléfono: +34600100210\nHorario: Lunes a Viernes: 09:00–20:00, Sábado: 10:00–14:00 y Domingo: Cerrado.\n\nSi quieres reservar, ¡dímelo!',
    );
  });

  it('no toca párrafos, listas cortas, numeraciones mezcladas ni líneas largas', () => {
    const parrafos =
      'He preparado la reserva para el lunes 21 a las 09:00 en Demo Centro.\n\n¿Confirmas esta reserva?';
    expect(unirListas(parrafos)).toBe(parrafos);
    const dos =
      'Opciones para corte de pelo:\n1. Bookmy Free Demo (Centro) - 18 €, 30 min, a solo 50 m.\n2. Bookmy Free Demo (Arroyo de la Miel) - 18 €, 30 min, a 16 km.\n\n¿Cuál te gustaría reservar?';
    expect(unirListas(dos)).toBe(dos);
    const mezcla = 'Tienes:\n1. 09:00\n10:30\n12:00';
    expect(unirListas(mezcla)).toBe(mezcla);
    const larga = `Tienes:\n${'Una línea que es mucho más larga que un elemento de lista corriente y moliente, de verdad'}\n10:30\n12:00`;
    expect(unirListas(larga)).toBe(larga);
    const sinDosPuntos = 'Hola\n09:00\n10:30\n12:00';
    expect(unirListas(sinDosPuntos)).toBe(sinDosPuntos);
    const direccion = 'Te espero en:\nCalle Larios 5\n29005 Málaga\nEspaña';
    expect(unirListas(direccion)).toBe(direccion);
  });

  it('una lista numerada entera va sin sus números; con comas dentro, en frases', () => {
    expect(unirListas('Tengo estas horas:\n1. 09:00\n2. 10:30\n3. 12:00')).toBe(
      'Tengo estas horas: 09:00, 10:30 y 12:00.',
    );
    expect(
      unirListas(
        'Opciones:\n1. Demo Playa: 30 minutos, 18 €, a 16 km.\n2. Demo Centro: 30 minutos, 18 €, a 50 m.\n3. Demo Norte: 30 minutos, 20 €, a 3 km.',
      ),
    ).toBe(
      'Opciones: Demo Playa: 30 minutos, 18 €, a 16 km. Demo Centro: 30 minutos, 18 €, a 50 m. Demo Norte: 30 minutos, 20 €, a 3 km.',
    );
  });

  /* De la revisión: «Eliges el servicio, Eliges la hora y Confirmas y
     listo» llevaba mayúsculas en mitad de la frase y dos «y» seguidas. */
  it('una línea con su propia «y» hace de la lista frases sueltas', () => {
    expect(
      textoPlano(
        'Te cuento cómo funciona:\nEliges el servicio\nEliges la hora\nConfirmas y listo\n\n¿Empezamos?',
      ),
    ).toBe(
      'Te cuento cómo funciona: Eliges el servicio. Eliges la hora. Confirmas y listo.\n\n¿Empezamos?',
    );
    expect(
      unirListas(
        'How it works:\nYou choose the service\nYou pick a time\nYou confirm and that is it',
      ),
    ).toBe(
      'How it works: You choose the service. You pick a time. You confirm and that is it.',
    );
    expect(unirListas('Servicios:\nCorte y peinado\nTinte\nMechas')).toBe(
      'Servicios: Corte y peinado. Tinte. Mechas.',
    );
  });

  it('dentro de la frase, las líneas que empiezan por una palabra corriente van en minúscula', () => {
    expect(
      unirListas(
        'Puedo ayudarte a:\nBuscar un servicio\nReservar una cita\nCancelar una reserva',
      ),
    ).toBe(
      'Puedo ayudarte a: buscar un servicio, reservar una cita y cancelar una reserva.',
    );
    expect(
      unirListas(
        'I can help you:\nFind a service\nBook an appointment\nCancel a booking',
      ),
    ).toBe(
      'I can help you: find a service, book an appointment and cancel a booking.',
    );
    expect(
      unirListas(
        'Opciones:\nA las 10:00 con Lucía\nA las 11:00 con Pedro\nA las 12:00 con Ana',
      ),
    ).toBe(
      'Opciones: a las 10:00 con Lucía, a las 11:00 con Pedro y a las 12:00 con Ana.',
    );
    expect(
      unirListas(
        'Tienes:\nUn corte a las 10:00\nManicura a las 11:00\nLa pedicura a las 12:00',
      ),
    ).toBe(
      'Tienes: un corte a las 10:00, Manicura a las 11:00 y la pedicura a las 12:00.',
    );
    expect(
      unirListas(
        'Para cambiarla puedes:\nResérvamela otra vez\nDímelo aquí\nCancelarla',
      ),
    ).toBe(
      'Para cambiarla puedes: resérvamela otra vez, dímelo aquí y cancelarla.',
    );
    expect(
      unirListas(
        "Steps:\nYou're choosing the service\nIt's booked\nI confirm it",
      ),
    ).toBe("Steps: you're choosing the service, it's booked and I confirm it.");
  });

  it('los nombres, las siglas, los servicios y los días guardan su mayúscula', () => {
    const nombres = [
      [
        'Te recomiendo:\nEl Rincón de Ana\nBarbería Paco\nDemo Playa',
        'Te recomiendo: El Rincón de Ana, Barbería Paco y Demo Playa.',
      ],
      ['Equipo:\nLola\nPaula\nMira', 'Equipo: Lola, Paula y Mira.'],
      [
        'Te ofrezco:\nSPA completo\nUVI facial\nTinte',
        'Te ofrezco: SPA completo, UVI facial y Tinte.',
      ],
      [
        'Here are your options:\nHaircut at 10:00\nHaircut at 11:00\nHaircut at 12:00',
        'Here are your options: Haircut at 10:00, Haircut at 11:00 and Haircut at 12:00.',
      ],
      [
        'Estos son los horarios de Demo Playa:\nLunes a viernes: 9:00 a 20:00\nSábado: 10:00 a 14:00\nDomingo: cerrado',
        'Estos son los horarios de Demo Playa: Lunes a viernes: 9:00 a 20:00, Sábado: 10:00 a 14:00 y Domingo: cerrado.',
      ],
    ];
    for (const [entra, sale] of nombres) expect(unirListas(entra)).toBe(sale);
  });

  it('textoPlano también las une', () => {
    expect(textoPlano('Tengo libre:\n- **09:00**\n- 10:30\n- 12:00')).toBe(
      'Tengo libre: 09:00, 10:30 y 12:00.',
    );
  });
});
