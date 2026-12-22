import { Role } from '@prisma/client';
import { contextoVacio } from '../logica/memoria';
import { SesionNegocio } from './asistente-negocio.tipos';
import {
  leerMemoriaNegocio,
  memoriaNegocioVacia,
  notaDeContextoNegocio,
  PropuestaNegocio,
  recordarCliente,
  siguienteRefNegocio,
  VERSION_MEMORIA_NEGOCIO,
} from './memoria-negocio';

const SESION: SesionNegocio = {
  usuario: {
    userId: 7,
    email: 'dueno@aura.es',
    role: Role.COMPANY_ADMIN,
    empresaId: 5,
  },
  userId: 7,
  rol: 'COMPANY_ADMIN',
  idioma: 'es',
  nombre: 'Marta',
  alcance: {
    empresaId: 5,
    empresa: 'Estudio Aura',
    countryId: 2,
    sedes: [
      { id: 3, nombre: 'Centro', zona: 'Europe/Madrid' },
      { id: 4, nombre: 'Las Palmas', zona: 'Atlantic/Canary' },
    ],
    sedeFija: null,
  },
};

describe('memoria del chat del negocio · lectura', () => {
  it('la memoria de la app (u otra forma) empieza vacía, pero respeta el cerrojo', () => {
    const app = {
      ...contextoVacio(),
      enCurso: { turno: 3, hasta: '2026-12-22T10:00:00.000Z' },
    };
    const leida = leerMemoriaNegocio(app);
    expect(leida).toEqual({
      ...memoriaNegocioVacia(),
      enCurso: { turno: 3, hasta: '2026-12-22T10:00:00.000Z' },
    });
    expect(leerMemoriaNegocio(null)).toEqual(memoriaNegocioVacia());
    expect(leerMemoriaNegocio('basura')).toEqual(memoriaNegocioVacia());
  });

  it('su propia versión se lee, sin fiarse de lo que no tiene forma', () => {
    const guardada = {
      ...memoriaNegocioVacia(),
      contador: 7,
      clientes: [
        {
          ref: 'k1',
          id: 40,
          nombre: 'Ana',
          contacto: null,
          deFuera: false,
          creadoAqui: false,
        },
        { ref: 'k2' },
      ],
      propuesta: { ref: 'p5', tipo: 'BORRAR_TODO', turno: 2, expiraEn: 'x' },
      clienteFoco: 40,
      idiomaEscrito: 'fr',
    };
    const leida = leerMemoriaNegocio(JSON.parse(JSON.stringify(guardada)));
    expect(leida.version).toBe(VERSION_MEMORIA_NEGOCIO);
    expect(leida.contador).toBe(7);
    expect(leida.clientes.map((c) => c.ref)).toEqual(['k1']);
    expect(leida.propuesta).toBeNull();
    expect(leida.clienteFoco).toBe(40);
    expect(leida.idiomaEscrito).toBeNull();
  });
});

describe('memoria del chat del negocio · referencias y clientes', () => {
  it('un solo contador para todas las referencias, que vuelve a empezar tras 9999', () => {
    const ctx = memoriaNegocioVacia();
    expect(siguienteRefNegocio(ctx, 'k')).toBe('k1');
    expect(siguienteRefNegocio(ctx, 'h')).toBe('h2');
    expect(siguienteRefNegocio(ctx, 'p')).toBe('p3');
    ctx.contador = 9999;
    expect(siguienteRefNegocio(ctx, 'c')).toBe('c1');
  });

  it('un cliente ya enseñado conserva su referencia y sus marcas', () => {
    const ctx = memoriaNegocioVacia();
    const a = recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana',
      contacto: '…678',
      deFuera: true,
      creadoAqui: false,
    });
    recordarCliente(ctx, {
      id: 41,
      nombre: 'Luis',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
    });
    const otra = recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana López',
      contacto: '…678',
      deFuera: false,
      creadoAqui: false,
    });
    expect(otra.ref).toBe(a.ref);
    expect(otra.deFuera).toBe(true);
    expect(otra.nombre).toBe('Ana López');
    expect(ctx.clientes.map((c) => c.id)).toEqual([41, 40]);
  });

  it('recuerda 24 como mucho y nunca olvida al cliente en foco', () => {
    const ctx = memoriaNegocioVacia();
    recordarCliente(ctx, {
      id: 1,
      nombre: 'Foco',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
    });
    ctx.clienteFoco = 1;
    for (let id = 2; id <= 30; id++) {
      recordarCliente(ctx, {
        id,
        nombre: `C${id}`,
        contacto: null,
        deFuera: false,
        creadoAqui: false,
      });
    }
    expect(ctx.clientes).toHaveLength(24);
    expect(ctx.clientes.some((c) => c.id === 1)).toBe(true);
    expect(ctx.clientes.some((c) => c.id === 2)).toBe(false);
  });
});

describe('memoria del chat del negocio · nota de contexto', () => {
  it('lleva el negocio, sus sedes, quién escribe y la hora en la sede', () => {
    const nota = notaDeContextoNegocio(memoriaNegocioVacia(), {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: SESION,
    });
    expect(nota).toContain('Estudio Aura');
    expect(nota).toContain('Centro (sede_id 3, huso Europe/Madrid)');
    expect(nota).toContain('Las Palmas (sede_id 4, huso Atlantic/Canary)');
    expect(nota).toContain('Marta, dueño del negocio');
    expect(nota).toContain('Hoy es 2026-12-22');
    expect(nota).toContain('Atlantic/Canary son las');
    expect(nota).not.toContain('MEMORIA DEL CHAT');
  });

  it('el admin de sede: solo su sede', () => {
    const nota = notaDeContextoNegocio(memoriaNegocioVacia(), {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: {
        ...SESION,
        rol: 'BRANCH_ADMIN',
        alcance: {
          ...SESION.alcance,
          sedes: [SESION.alcance.sedes[0]],
          sedeFija: 3,
        },
      },
    });
    expect(nota).toContain('administra solo esta sede');
    expect(nota).toContain('administrador de la sede');
    expect(nota).not.toContain('Las Palmas');
  });

  it('el cliente en foco y la propuesta pendiente, con el contacto enmascarado', () => {
    const ctx = memoriaNegocioVacia();
    const ana = recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana López',
      contacto: '…678 · a***@gmail.com',
      deFuera: false,
      creadoAqui: false,
    });
    ctx.clienteFoco = 40;
    const propuesta: PropuestaNegocio = {
      ref: 'p9',
      tipo: 'ALTA_CLIENTE',
      turno: 2,
      expiraEn: '2026-12-22T10:00:00.000Z',
      clienteId: null,
      clienteNombre: 'Luis Gil',
      cliente: null,
      alta: {
        nombre: 'Luis Gil',
        telefono: '+34600999111',
        email: 'luis.gil@correo.es',
      },
    };
    ctx.propuesta = propuesta;
    const nota = notaDeContextoNegocio(ctx, {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: SESION,
    });
    expect(nota).toContain(
      `Cliente en foco: Ana López (${ana.ref}, …678 · a***@gmail.com)`,
    );
    expect(nota).toContain('Propuesta pendiente p9: dar de alta a Luis Gil');
    /* Nunca el contacto entero (tampoco el del alta). */
    expect(nota).not.toContain('600999111');
    expect(nota).not.toContain('luis.gil@correo.es');
  });

  it('una propuesta caducada ya no sale', () => {
    const ctx = memoriaNegocioVacia();
    ctx.propuesta = {
      ref: 'p2',
      tipo: 'CANCELACION',
      turno: 1,
      expiraEn: '2026-12-22T09:00:00.000Z',
      clienteId: 40,
      clienteNombre: 'Ana',
      cliente: null,
      citaId: 77,
      cita: {
        servicio: 'Corte',
        sede: 'Centro',
        fecha: 'hoy',
        hora: '12:00',
        profesional: 'Lucía',
      },
    };
    const nota = notaDeContextoNegocio(ctx, {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: SESION,
    });
    expect(nota).not.toContain('p2');
  });
});
