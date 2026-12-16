import { Injectable } from '@nestjs/common';
import { AppointmentStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PerfilCliente } from '../asistente-bookmy.tipos';
import { fechaRelativa, idiomaDe, Idioma } from '../logica/formato';
import { diaEnZona, minutosEnZona, zonaValida } from '../logica/tiempo';
import { traducir } from './catalogo.service';

const ZONA_POR_DEFECTO = process.env.APP_TIMEZONE || 'Europe/Madrid';

/** Estados que no cuentan como visita ni ocupan agenda. */
export const ESTADOS_ANULADOS: AppointmentStatus[] = [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW];

/** Una cita por delante: pendiente o confirmada, desde ahora. */
const ESTADOS_PROXIMAS: AppointmentStatus[] = [
  AppointmentStatus.PENDING,
  AppointmentStatus.CONFIRMED,
];

const primerNombre = (nombre: string | null | undefined) => {
  const limpio = (nombre ?? '').trim();
  return limpio ? limpio.split(/\s+/)[0] : null;
};

/**
 * Lo que el asistente sabe del usuario para tratarle como a un cliente
 * habitual: sus visitas, lo que suele pedir y con quién. Solo datos del
 * propio usuario de la sesión.
 */
@Injectable()
export class PerfilClienteService {
  constructor(private readonly prisma: PrismaService) {}

  private citasPasadas(userId: number, ahora: Date, sedeId?: number) {
    return this.prisma.appointment.findMany({
      where: {
        userId,
        estado: { notIn: ESTADOS_ANULADOS },
        horaInicio: { lt: ahora },
        extensionDeId: null,
        ...(sedeId ? { sedeId } : {}),
      },
      orderBy: { horaInicio: 'desc' },
      take: 200,
      select: {
        id: true,
        horaInicio: true,
        serviceId: true,
        sedeId: true,
        profesionalId: true,
        service: { select: { translations: { select: { language: true, name: true } } } },
        sede: { select: { nombre: true, zonaHoraria: true, country: { select: { zonaHoraria: true } } } },
        profesional: { select: { nombre: true } },
      },
    });
  }

  /**
   * Cuántas citas tiene por delante (las mismas que enseña mis_citas). Si
   * no se pueden contar, null: la nota de contexto no dirá ni que sí ni
   * que no.
   */
  async contarProximas(userId: number): Promise<number | null> {
    try {
      return await this.prisma.appointment.count({
        where: {
          userId,
          estado: { in: ESTADOS_PROXIMAS },
          horaInicio: { gte: new Date() },
        },
      });
    } catch {
      return null;
    }
  }

  async calcularPerfil(userId: number, ubicacion?: { lat: number; lng: number } | null): Promise<PerfilCliente> {
    const ahora = new Date();
    const [usuario, pasadas, valoradas, proximas] = await Promise.all([
      this.prisma.users.findUnique({
        where: { id: userId },
        select: {
          UserData: { select: { name: true, idioma: true, country: { select: { zonaHoraria: true } } } },
          UserLocation: { select: { city: true, latitude: true, longitude: true } },
        },
      }),
      this.citasPasadas(userId, ahora),
      this.prisma.resena.findMany({
        where: { usuarioId: userId, calificacion: { gte: 4 }, serviceId: { not: null } },
        select: { serviceId: true },
        take: 50,
      }),
      this.contarProximas(userId),
    ]);

    const idioma: Idioma = idiomaDe(usuario?.UserData?.idioma);
    const zonaUsuario = usuario?.UserData?.country?.zonaHoraria;
    const zona = zonaValida(zonaUsuario) ? zonaUsuario : ZONA_POR_DEFECTO;

    const cuenta = <K>(clave: (c: (typeof pasadas)[number]) => K) => {
      const mapa = new Map<K, number>();
      for (const c of pasadas) mapa.set(clave(c), (mapa.get(clave(c)) ?? 0) + 1);
      return [...mapa.entries()].sort((a, b) => b[1] - a[1]);
    };

    const ultima = pasadas[0];
    const servicioTop = cuenta((c) => c.serviceId)[0];
    const profesionalTop = cuenta((c) => `${c.profesionalId}|${c.sedeId}`)[0];
    const citaDe = (pred: (c: (typeof pasadas)[number]) => boolean) => pasadas.find(pred);

    const zonaDe = (c: (typeof pasadas)[number]) => {
      const z = c.sede?.zonaHoraria || c.sede?.country?.zonaHoraria;
      return zonaValida(z) ? z : zona;
    };

    let servicioHabitual: PerfilCliente['servicioHabitual'] = null;
    if (servicioTop && servicioTop[1] >= 2) {
      const c = citaDe((x) => x.serviceId === servicioTop[0]);
      if (c) servicioHabitual = { id: c.serviceId, nombre: traducir(c.service.translations, idioma).nombre };
    }
    let profesionalHabitual: PerfilCliente['profesionalHabitual'] = null;
    if (profesionalTop && profesionalTop[1] >= 2) {
      const [proId, sedeId] = String(profesionalTop[0]).split('|').map(Number);
      const c = citaDe((x) => x.profesionalId === proId);
      if (c) profesionalHabitual = { id: proId, nombre: c.profesional.nombre, sedeId };
    }

    const lat = ubicacion?.lat ?? usuario?.UserLocation?.latitude ?? null;
    const lng = ubicacion?.lng ?? usuario?.UserLocation?.longitude ?? null;

    return {
      nombre: primerNombre(usuario?.UserData?.name),
      idioma,
      visitas: pasadas.length,
      ultimaVisita: ultima
        ? {
            servicioId: ultima.serviceId,
            servicio: traducir(ultima.service.translations, idioma).nombre,
            sedeId: ultima.sedeId,
            sede: ultima.sede.nombre,
            profesional: ultima.profesional.nombre,
            dia: diaEnZona(ultima.horaInicio, zonaDe(ultima)),
          }
        : null,
      servicioHabitual,
      profesionalHabitual,
      serviciosQueLeEncantaron: [...new Set(valoradas.map((v) => v.serviceId).filter((v): v is number => v != null))],
      proximas,
      ciudad: usuario?.UserLocation?.city ?? null,
      lat,
      lng,
      zona,
      calculadoEn: ahora.toISOString(),
    };
  }

  /** Historial detallado para la herramienta mi_historial. */
  async historial(userId: number, idioma: Idioma, zona: string, sedeId?: number) {
    const ahora = new Date();
    const hoy = diaEnZona(ahora, zona);
    const [pasadas, proximas] = await Promise.all([
      this.citasPasadas(userId, ahora, sedeId),
      this.proximasCitas(userId, idioma, zona),
    ]);
    const zonaDe = (c: (typeof pasadas)[number]) => {
      const z = c.sede?.zonaHoraria || c.sede?.country?.zonaHoraria;
      return zonaValida(z) ? z : zona;
    };
    return {
      visitas: pasadas.length,
      ultimas: pasadas.slice(0, 6).map((c) => {
        const z = zonaDe(c);
        const dia = diaEnZona(c.horaInicio, z);
        const min = minutosEnZona(c.horaInicio, z);
        return {
          servicio_id: c.serviceId,
          servicio: traducir(c.service.translations, idioma).nombre,
          sede_id: c.sedeId,
          sede: c.sede.nombre,
          profesional_id: c.profesionalId,
          profesional: c.profesional.nombre,
          cuando: `${fechaRelativa(dia, hoy, idioma)} (${dia}) ${idioma === 'en' ? 'at' : 'a las'} ${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`,
        };
      }),
      proximas_citas: proximas.map((c) => ({ servicio: c.servicio, sede: c.sede, fecha: c.fecha, hora: c.hora, profesional: c.profesional })),
    };
  }

  /** Próximas citas activas del usuario (no canceladas, desde ahora). */
  async proximasCitas(userId: number, idioma: Idioma, zona: string) {
    const ahora = new Date();
    const hoy = diaEnZona(ahora, zona);
    const citas = await this.prisma.appointment.findMany({
      where: {
        userId,
        estado: { in: ESTADOS_PROXIMAS },
        horaInicio: { gte: ahora },
      },
      orderBy: { horaInicio: 'asc' },
      take: 8,
      select: {
        id: true,
        horaInicio: true,
        estado: true,
        sedeId: true,
        service: { select: { translations: { select: { language: true, name: true } } } },
        sede: { select: { nombre: true, direccion: true, zonaHoraria: true, country: { select: { zonaHoraria: true } } } },
        profesional: { select: { nombre: true } },
      },
    });
    return citas.map((c) => {
      const zc = c.sede?.zonaHoraria || c.sede?.country?.zonaHoraria;
      const z = zonaValida(zc) ? zc : zona;
      const dia = diaEnZona(c.horaInicio, z);
      const min = minutosEnZona(c.horaInicio, z);
      return {
        id: c.id,
        sedeId: c.sedeId,
        servicio: traducir(c.service.translations, idioma).nombre,
        sede: c.sede.nombre,
        direccion: c.sede.direccion ?? null,
        dia,
        fecha: fechaRelativa(dia, hoy, idioma),
        hora: `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`,
        profesional: c.profesional.nombre,
        estado: c.estado,
      };
    });
  }
}
