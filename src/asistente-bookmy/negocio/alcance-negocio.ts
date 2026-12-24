/* ============================================================
   Alcance del asistente del negocio (panel)
   ------------------------------------------------------------
   Qué puede tocar quien escribe, como filtros de Prisma. Las
   mismas reglas que el panel:
    · citas: las de las sedes de su alcance;
    · cartera de clientes: la de ClientManagementService.listClients
      (una cita en su empresa o una fila en clientes_empresa; el admin
      de sede, solo su sede);
    · profesionales: la de AccessControlService
      .ensureProfessionalAccessForUser (dueño: su empresa; admin de
      sede: los de su sede).
============================================================ */
import { Prisma, Role } from '@prisma/client';
import { Idioma } from '../logica/formato';
import { AlcanceNegocio, SedeDelAlcance } from './asistente-negocio.tipos';
import { nombreEntreComillas } from './memoria-negocio';

/** La sede si es de su alcance; si no, null. */
export function sedeDelAlcance(
  alcance: AlcanceNegocio,
  sedeId: number | null | undefined,
): SedeDelAlcance | null {
  if (sedeId == null) return null;
  return alcance.sedes.find((s) => s.id === sedeId) ?? null;
}

/** Las citas de las sedes de su alcance. */
export function citasDelAlcance(
  alcance: AlcanceNegocio,
): Prisma.AppointmentWhereInput {
  return alcance.sedeFija != null
    ? { sedeId: alcance.sedeFija }
    : { sedeId: { in: alcance.sedes.map((s) => s.id) } };
}

/** Su cartera de clientes (como el listado de clientes del panel). */
export function carteraDelAlcance(
  alcance: AlcanceNegocio,
): Prisma.UsersWhereInput {
  return {
    role: Role.CLIENT,
    OR:
      alcance.sedeFija != null
        ? [
            { Appointment: { some: { sedeId: alcance.sedeFija } } },
            { clientesEmpresa: { some: { sedeId: alcance.sedeFija } } },
          ]
        : [
            {
              Appointment: {
                some: { sede: { empresaId: alcance.empresaId } },
              },
            },
            { clientesEmpresa: { some: { empresaId: alcance.empresaId } } },
          ],
  };
}

/** Los profesionales que puede gestionar (como AccessControlService). */
export function profesionalesDelAlcance(
  alcance: AlcanceNegocio,
): Prisma.ProfesionalWhereInput {
  return alcance.sedeFija != null
    ? { sedeId: alcance.sedeFija }
    : { sede: { empresaId: alcance.empresaId } };
}

/**
 * El texto para una sede que no es suya. Al admin de sede: que desde aquí
 * solo gestiona la suya (con su nombre) y quién lleva lo de las otras, sin
 * nada de ellas (prueba en vivo del 23/12, sede-H1, msgs 3472 y 3488). En
 * inglés, para el texto fijo de una conversación en inglés, con el nombre
 * entre las comillas del inglés.
 */
export function textoSedeAjena(
  alcance: AlcanceNegocio,
  idioma: Idioma = 'es',
): string {
  if (alcance.sedeFija == null) {
    return idioma === 'en'
      ? "That location isn't part of your business."
      : 'Esa sede no es de tu negocio.';
  }
  const suya = sedeDelAlcance(alcance, alcance.sedeFija);
  const nombre = suya ? nombreEntreComillas(suya.nombre) : null;
  if (idioma === 'en') {
    return `That location isn't yours: from here you can only manage your own location${
      nombre ? `, "${nombre.slice(1, -1)}"` : ''
    }. Bookings and appointments at another location are handled by the business owner or that location's admin.`;
  }
  return `Esa sede no es la tuya: desde aquí solo puedes gestionar tu sede${
    nombre ? `, ${nombre}` : ''
  }. Las reservas y las citas de otra sede las gestiona el dueño del negocio o el administrador de esa sede.`;
}
