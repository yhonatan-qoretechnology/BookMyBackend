/* ============================================================
   La migración del asistente del negocio y el script que la aplica
   ------------------------------------------------------------
   El script se ejecuta de verdad, pero con un psql de mentira
   delante en el PATH: apunta las llamadas, guarda el fichero que
   se aplicaría y contesta lo justo. No conecta con ninguna base:
   DATABASE_URL va en el entorno (así el script no lee el .env) y
   apunta a un puerto cerrado.
============================================================ */
import { spawnSync } from 'child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const RAIZ = join(__dirname, '..', '..');
const SCRIPT = join(RAIZ, 'scripts', 'aplicar-migraciones-pendientes.sh');
const MIGRACION = '20261222120000_asistente_negocio';
const SQL = readFileSync(
  join(RAIZ, 'prisma', 'migrations', MIGRACION, 'migration.sql'),
  'utf-8',
);

/**
 * psql de mentira. Solo queda pendiente la migración de PENDIENTE; las
 * demás salen como ya aplicadas. Con -f copia el fichero en CAPTURA y,
 * si hay FALLO_PSQL, falla como lo haría postgres.
 */
const PSQL_DE_MENTIRA = `#!/usr/bin/env bash
todo="$*"
echo llamada >> "$CAPTURA/llamadas"
sql=""
fichero=""
while [ $# -gt 0 ]; do
  case "$1" in
    -c) sql="$2"; shift ;;
    -f) fichero="$2"; shift ;;
  esac
  shift
done
if [ -n "$fichero" ]; then
  printf '%s\\n' "$todo" > "$CAPTURA/llamada-f"
  cp "$fichero" "$CAPTURA/$(basename "$fichero")"
  if [ -n "$FALLO_PSQL" ]; then
    echo "$FALLO_PSQL" >&2
    exit 3
  fi
  exit 0
fi
case "$sql" in
  *server_version*) echo "  servidor: 16.4   base: prueba" ;;
  *"table_name = '_prisma_migrations'"*)
    echo "applied_steps_count,checksum,finished_at,id,logs,migration_name,rolled_back_at,started_at" ;;
  *"migration_name = '$PENDIENTE'"*) echo 0 ;;
  *'FROM "_prisma_migrations" WHERE migration_name'*) echo 1 ;;
esac
exit 0
`;

interface Ejecucion {
  status: number | null;
  salida: string;
  /** cuántas veces contestó el psql de mentira */
  llamadas: number;
  /** la llamada que aplica un fichero (null si no la hubo) */
  llamadaF: string | null;
  /** el fichero que se habría aplicado (null si no se aplicó nada) */
  aplicado: string | null;
}

let capturas: string[] = [];

function ejecutar(entorno: Record<string, string> = {}): Ejecucion {
  const captura = mkdtempSync(join(tmpdir(), 'migracion-negocio-'));
  capturas.push(captura);
  const bin = join(captura, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'psql'), PSQL_DE_MENTIRA, { mode: 0o755 });

  const r = spawnSync('bash', [SCRIPT], {
    encoding: 'utf-8',
    timeout: 60_000,
    env: {
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      DATABASE_URL: 'postgresql://prueba:prueba@127.0.0.1:1/prueba',
      CAPTURA: captura,
      PENDIENTE: MIGRACION,
      ...entorno,
    },
  });
  const leer = (nombre: string) => {
    const ruta = join(captura, nombre);
    return existsSync(ruta) ? readFileSync(ruta, 'utf-8') : null;
  };
  return {
    status: r.status,
    salida: `${r.stdout}${r.stderr}`,
    llamadas: (leer('llamadas') ?? '').split('\n').filter(Boolean).length,
    llamadaF: leer('llamada-f'),
    aplicado: leer(`${MIGRACION}.sql`),
  };
}

/** La primera línea que no es un comentario ni está vacía. */
const primeraSentencia = (sql: string) =>
  sql
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('--'));

jest.setTimeout(60_000);

afterEach(() => {
  for (const c of capturas) rmSync(c, { recursive: true, force: true });
  capturas = [];
});

describe('aplicar-migraciones-pendientes.sh · sin colgarse detrás de un bloqueo', () => {
  it('cada migración va en su transacción y espera 5 s como mucho a que suelten una tabla', () => {
    const r = ejecutar({ APLICAR: 'si' });

    expect(r.status).toBe(0);
    /* Contestó el psql de mentira, no uno de verdad. */
    expect(r.llamadas).toBeGreaterThan(0);
    expect(r.llamadaF).toContain('--single-transaction');
    expect(r.llamadaF).toContain('ON_ERROR_STOP=1');

    const aplicado = r.aplicado!;
    /* Lo primero de la transacción es el límite; luego la migración tal
       cual y, al final, su fila en el registro de Prisma. */
    expect(primeraSentencia(aplicado)).toBe("SET LOCAL lock_timeout = '5s';");
    expect(aplicado).toContain(SQL);
    expect(aplicado.indexOf('lock_timeout')).toBeLessThan(
      aplicado.indexOf(SQL),
    );
    expect(
      aplicado.indexOf('INSERT INTO "_prisma_migrations"'),
    ).toBeGreaterThan(aplicado.indexOf(SQL));
  });

  it('si salta el límite, para sin dejar nada a medias y explica que se puede repetir', () => {
    const r = ejecutar({
      APLICAR: 'si',
      FALLO_PSQL:
        'psql:/tmp/x/m.sql:42: ERROR:  55P03: canceling statement due to lock timeout',
    });

    expect(r.status).toBe(1);
    expect(r.salida).toContain('FALLO (nada de esta migracion se ha aplicado)');
    /* Lo que dijo postgres, tal cual. */
    expect(r.salida).toContain('canceling statement due to lock timeout');
    expect(r.salida).toContain('tenia bloqueada una tabla mas de 5s');
    expect(r.salida).toMatch(/vuelve a lanzar el script/i);
  });

  it('lo reconoce también con postgres en español, por el código 55P03', () => {
    const r = ejecutar({
      APLICAR: 'si',
      FALLO_PSQL:
        'ERROR:  55P03: cancelando la sentencia debido a que se agotó el tiempo de espera de candados',
    });

    expect(r.status).toBe(1);
    expect(r.salida).toContain('tenia bloqueada una tabla mas de 5s');
  });

  it('otro fallo no habla de bloqueos, pero también dice que se puede repetir', () => {
    const r = ejecutar({
      APLICAR: 'si',
      FALLO_PSQL: 'ERROR:  42P07: relation "asistente_negocios" already exists',
    });

    expect(r.status).toBe(1);
    expect(r.salida).not.toContain('bloqueada');
    expect(r.salida).toMatch(/vuelve a lanzar el script/i);
  });

  it('el ensayo no aplica nada', () => {
    const r = ejecutar();

    expect(r.status).toBe(0);
    expect(r.salida).toContain('ENSAYO');
    expect(r.llamadas).toBeGreaterThan(0);
    expect(r.llamadaF).toBeNull();
    expect(r.aplicado).toBeNull();
  });
});

describe(`${MIGRACION} · las reservas de la app que ya había`, () => {
  it('rellena su empresa con la de la sede de su cita, solo si no la tienen', () => {
    expect(SQL).toMatch(
      /UPDATE "asistente_reservas" AS ar\s+SET "empresa_id" = s\."empresaId"\s+FROM "Appointment" AS a\s+JOIN "sedes" AS s ON s\."id" = a\."sedeId"\s+WHERE ar\."appointment_id" = a\."id"\s+AND ar\."empresa_id" IS NULL;/,
    );
    /* Después de crear la columna. */
    const columna = SQL.indexOf(
      'ADD COLUMN     "empresa_id" INTEGER,\nADD COLUMN     "origen"',
    );
    expect(columna).toBeGreaterThan(-1);
    expect(SQL.indexOf('UPDATE "asistente_reservas"')).toBeGreaterThan(columna);
  });
});
