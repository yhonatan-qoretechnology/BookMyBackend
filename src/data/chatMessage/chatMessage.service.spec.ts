import { Role } from '@prisma/client';
import { ChatMessageService } from './chatMessage.service';

/*
 * GET /ChatMessage/users?email=… busca a alguien por su correo COMPLETO.
 * Lo usa cualquiera con sesión, también un cliente de la app, y devuelve el
 * correo, el rol, el nombre, la empresa y la sede de quien encaje.
 *
 * Con Prisma, `{ equals, mode: 'insensitive' }` en PostgreSQL es un ILIKE que
 * no escapa los comodines: `%` es «cualquier cosa» y `_` es «un carácter».
 * Mandando `a%`, `b%`… se sacaban uno a uno todos los correos de la
 * plataforma, los de los administradores incluidos. Estas pruebas fijan que la
 * búsqueda es una igualdad exacta (sin distinguir mayúsculas) en los cuatro
 * sitios donde mira: el correo de acceso, el de los datos personales, el
 * personal del especialista y el de la empresa.
 */

/* ── Una base de mentira que se comporta como PostgreSQL ─────────────────── */

const USUARIOS = [
  { id: 1, email: 'admin@bookmy.es', role: Role.SUPER_ADMIN, nombre: 'Admin' },
  /* El orden importa: «anaxlopez» va antes que «ana_lopez». En un ILIKE el
     `_` de «ana_lopez» encaja con la «x» y saldría la persona equivocada. */
  { id: 2, email: 'anaxlopez@gmail.com', role: Role.CLIENT, nombre: 'Ana X' },
  {
    id: 3,
    email: 'ana_lopez@gmail.com',
    role: Role.CLIENT,
    nombre: 'Ana López',
  },
  { id: 4, email: 'cliente@gmail.com', role: Role.CLIENT, nombre: 'Cliente' },
  /* Un especialista entra con un correo sintético; el suyo está en Profesional */
  {
    id: 5,
    email: 'pro-7@especialistas.bookmy',
    role: Role.EMPLOYEE,
    nombre: 'Lucía',
  },
  { id: 6, email: 'dueno@salon.es', role: Role.COMPANY_ADMIN, nombre: 'Dueño' },
];
const DATOS_PERSONALES = [{ userId: 4, email: 'Cliente.Personal@Gmail.com' }];
const PROFESIONALES = [
  { id: 7, emailPersonal: 'lucia_perez@gmail.com', user_id: 5 },
];
const EMPRESAS = [{ id: 3, nombre: 'Salón Ana', email: 'hola@salonana.es' }];
const PERFILES_ADMIN = [{ userId: 6, empresaId: 3, sedeId: null }];

const minus = (s: string | null | undefined) =>
  s == null ? null : s.toLowerCase();

/** `LIKE` de PostgreSQL pasado a expresión regular: `%`, `_` y `\` para escapar. */
function encajaIlike(
  valor: string | null | undefined,
  patron: string,
): boolean {
  if (valor == null) return false;
  let re = '';
  for (let i = 0; i < patron.length; i++) {
    const c = patron[i];
    if (c === '\\' && i + 1 < patron.length) re += escaparRegex(patron[++i]);
    else if (c === '%') re += '.*';
    else if (c === '_') re += '.';
    else re += escaparRegex(c);
  }
  return new RegExp(`^${re}$`, 'is').test(valor);
}
const escaparRegex = (c: string) => c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/**
 * Un filtro de texto de Prisma tal y como lo ejecuta PostgreSQL:
 * `{ equals, mode: 'insensitive' }` es ILIKE (con comodines); lo demás, igualdad.
 */
function encajaTexto(valor: string | null | undefined, filtro: any): boolean {
  if (typeof filtro === 'string') return valor === filtro;
  if (filtro?.mode === 'insensitive' && 'equals' in filtro)
    return encajaIlike(valor, filtro.equals);
  if (filtro && 'equals' in filtro) return valor === filtro.equals;
  throw new Error(
    `Filtro de texto que la base de mentira no sabe leer: ${JSON.stringify(filtro)}`,
  );
}

/** SQL de `$queryRaw`, venga como plantilla etiquetada o como `Prisma.sql`. */
type ConsultaCruda = { texto: string; valores: unknown[] };
function leerConsulta(args: any[]): ConsultaCruda {
  const [primero, ...resto] = args;
  /* Ojo: un array también tiene `.values` (el método), así que hay que
     mirar si es un array antes de leer `.strings` y `.values`. */
  const esSql =
    !Array.isArray(primero) && primero != null && 'strings' in primero;
  const trozos: readonly string[] = esSql ? primero.strings : primero;
  const valores: unknown[] = esSql ? primero.values : resto;
  const texto = trozos.reduce((acc, t, i) => acc + (i ? `$${i}` : '') + t, '');
  return { texto, valores };
}

function prismaFalso() {
  const consultas: ConsultaCruda[] = [];
  const filtrosDeTexto: any[] = [];
  const usuarioCompleto = (u: (typeof USUARIOS)[number]) => {
    const perfil = PERFILES_ADMIN.find((p) => p.userId === u.id);
    const empresa = EMPRESAS.find((e) => e.id === perfil?.empresaId);
    return {
      id: u.id,
      email: u.email,
      role: u.role,
      fotoPerfil: null,
      UserStatus: null,
      UserData: { name: u.nombre },
      AdminProfile: perfil
        ? { empresa: empresa ? { nombre: empresa.nombre } : null, sede: null }
        : null,
    };
  };
  const anotar = (filtro: any) => {
    filtrosDeTexto.push(filtro);
    return filtro;
  };

  return {
    consultas,
    filtrosDeTexto,

    users: {
      findFirst: async ({ where }: any) => {
        const u = USUARIOS.find((fila) =>
          (where.OR as any[]).some((c) =>
            c.email
              ? encajaTexto(fila.email, anotar(c.email))
              : encajaTexto(
                  DATOS_PERSONALES.find((d) => d.userId === fila.id)?.email,
                  anotar(c.UserData.email),
                ),
          ),
        );
        return u ? usuarioCompleto(u) : null;
      },
      findUnique: async ({ where }: any) => {
        const u = USUARIOS.find((fila) => fila.id === where.id);
        return u ? usuarioCompleto(u) : null;
      },
    },
    profesional: {
      findFirst: async ({ where }: any) =>
        PROFESIONALES.find(
          (p) =>
            encajaTexto(p.emailPersonal, anotar(where.emailPersonal)) &&
            p.user_id != null,
        ) ?? null,
    },
    empresa: {
      findFirst: async ({ where }: any) => {
        const e = EMPRESAS.find((fila) =>
          encajaTexto(fila.email, anotar(where.email)),
        );
        return e ? { id: e.id, nombre: e.nombre } : null;
      },
    },
    adminProfile: {
      findFirst: async ({ where }: any) => {
        const empresaId = where.empresaId ?? where.OR?.[0]?.empresaId;
        const p = PERFILES_ADMIN.find(
          (fila) =>
            fila.empresaId === empresaId &&
            (!where.user?.role ||
              USUARIOS.find((u) => u.id === fila.userId)?.role ===
                where.user.role),
        );
        return p ? { userId: p.userId } : null;
      },
    },

    /**
     * SQL a mano. Solo entiende la forma segura: `LOWER(col) = LOWER($n)` con
     * el correo como parámetro. Cualquier LIKE o comodín hace fallar la prueba.
     */
    $queryRaw: async (...args: any[]) => {
      const consulta = leerConsulta(args);
      consultas.push(consulta);
      const { texto, valores } = consulta;
      if (/\b(I?LIKE|SIMILAR)\b|~/i.test(texto)) {
        throw new Error(
          `La búsqueda por correo no puede usar patrones: ${texto}`,
        );
      }
      const buscado = minus(valores[0] as string);
      const igual = (v: string | null | undefined) => minus(v) === buscado;

      const tabla = /FROM\s+"(\w+)"/i.exec(texto)?.[1];
      switch (tabla) {
        case 'users':
          return USUARIOS.map((u) => ({
            u,
            acceso: igual(u.email),
            personal: igual(
              DATOS_PERSONALES.find((d) => d.userId === u.id)?.email,
            ),
          }))
            .filter((f) => f.acceso || f.personal)
            .sort(
              (a, b) => Number(b.acceso) - Number(a.acceso) || a.u.id - b.u.id,
            )
            .slice(0, 1)
            .map((f) => ({ id: f.u.id }));
        case 'profesionales':
          return PROFESIONALES.filter(
            (p) => igual(p.emailPersonal) && p.user_id != null,
          )
            .slice(0, 1)
            .map((p) => ({ user_id: p.user_id }));
        case 'empresas':
          return EMPRESAS.filter((e) => igual(e.email))
            .slice(0, 1)
            .map((e) => ({ id: e.id, nombre: e.nombre }));
        default:
          throw new Error(`Tabla que la base de mentira no conoce: ${tabla}`);
      }
    },
  };
}

describe('ChatMessageService.findUserByEmail', () => {
  let prisma: ReturnType<typeof prismaFalso>;
  let servicio: ChatMessageService;

  beforeEach(() => {
    prisma = prismaFalso();
    servicio = new ChatMessageService(
      prisma as any,
      {} as any,
      {} as any,
      {} as any,
    );
  });

  const buscar = (email: string) => servicio.findUserByEmail({ email });

  describe('los comodines de SQL no encuentran a nadie', () => {
    it.each([
      ['% (todo)', '%'],
      ['un prefijo, para recorrer los correos letra a letra', 'a%'],
      ['todos los de un dominio', '%@bookmy.es'],
      ['un carácter cualquiera al principio', '_dmin@bookmy.es'],
      ['un carácter cualquiera al final', 'admin@bookmy.e_'],
      ['solo guiones bajos', '_______________'],
      ['mezcla de los dos', '%min@_ookmy.%'],
    ])('en el correo de acceso: %s', async (_caso, patron) => {
      await expect(buscar(patron)).resolves.toBeNull();
    });

    it('en el correo de los datos personales', async () => {
      await expect(buscar('cliente.personal@%')).resolves.toBeNull();
    });

    it('en el correo personal de un especialista', async () => {
      await expect(buscar('lucia%')).resolves.toBeNull();
      await expect(buscar('lucia_perez@gmail.co_')).resolves.toBeNull();
    });

    it('en el correo de una empresa (no lleva a su administrador)', async () => {
      await expect(buscar('hola@salon%')).resolves.toBeNull();
      await expect(buscar('hola@salonana.e_')).resolves.toBeNull();
    });

    it('un guion bajo de un correo real no trae a otra persona', async () => {
      /* Con ILIKE, «ana_lopez» encaja con «anaxlopez», que está antes */
      const encontrado = await buscar('ana_lopez@gmail.com');
      expect(encontrado?.id).toBe(3);
      expect(encontrado?.email).toBe('ana_lopez@gmail.com');
    });
  });

  describe('el correo completo sigue funcionando', () => {
    it('sin distinguir mayúsculas ni espacios alrededor', async () => {
      const encontrado = await buscar('  ADMIN@Bookmy.ES ');
      expect(encontrado?.id).toBe(1);
    });

    it('por el correo de los datos personales', async () => {
      await expect(buscar('cliente.personal@gmail.com')).resolves.toMatchObject(
        { id: 4 },
      );
    });

    it('por el correo personal de un especialista', async () => {
      await expect(buscar('Lucia_Perez@gmail.com')).resolves.toMatchObject({
        id: 5,
      });
    });

    it('por el correo de una empresa, que lleva a su administrador', async () => {
      await expect(buscar('HOLA@salonana.es')).resolves.toMatchObject({
        id: 6,
        empresaBuscada: 'Salón Ana',
      });
    });

    it('un correo que no existe da null', async () => {
      await expect(buscar('nadie@gmail.com')).resolves.toBeNull();
    });
  });

  describe('cómo pregunta a la base', () => {
    it('compara con LOWER(…) = LOWER(…) y el correo va como parámetro, nunca pegado al SQL', async () => {
      const raro = "x'%_\\ OR '1'='1@gmail.com";
      await expect(buscar(raro)).resolves.toBeNull();

      /* Pasa por las cuatro columnas: acceso y datos personales, especialista y empresa */
      expect(
        prisma.consultas.map((c) => /FROM\s+"(\w+)"/.exec(c.texto)?.[1]),
      ).toEqual(['users', 'profesionales', 'empresas']);
      for (const { texto, valores } of prisma.consultas) {
        expect(texto).toMatch(/LOWER\([^)]*\)\s*=\s*LOWER\(\$\d+\)/);
        expect(texto).not.toMatch(/\bI?LIKE\b/i);
        expect(texto).not.toContain(raro);
        expect(valores).toContain(raro.trim().toLowerCase());
      }
      expect(prisma.consultas[0].texto).toMatch(/LOWER\(u\."email"\)/);
      expect(prisma.consultas[0].texto).toMatch(/LOWER\(d\."email"\)/);
      expect(prisma.consultas[1].texto).toMatch(/LOWER\(p\."email_personal"\)/);
      expect(prisma.consultas[2].texto).toMatch(/LOWER\(e\."email"\)/);
    });

    it('no usa ningún filtro de Prisma con mode insensitive (en PostgreSQL es ILIKE)', async () => {
      await buscar('nadie@gmail.com');
      await buscar('ana_lopez@gmail.com');
      expect(prisma.filtrosDeTexto).toEqual([]);
    });
  });

  it('sin correo, pide uno', async () => {
    await expect(buscar('   ')).rejects.toThrow(
      'Indica el correo de la persona.',
    );
  });
});
