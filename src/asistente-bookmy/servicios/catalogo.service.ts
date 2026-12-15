import { Injectable } from '@nestjs/common';
import { ClientState, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  distanciaKm,
  duracionLegible,
  formatearPrecio,
  Idioma,
  recortar,
} from '../logica/formato';
import { resumenSemanal } from '../logica/horario';

type Traduccion = { language: string; name: string; description?: string | null };

/** El nombre en el idioma pedido; si no, en español; si no, el primero. */
export function traducir(traducciones: Traduccion[], idioma: Idioma): { nombre: string; descripcion: string | null } {
  const t =
    traducciones.find((x) => x.language?.toLowerCase().startsWith(idioma)) ??
    traducciones.find((x) => x.language?.toLowerCase().startsWith('es')) ??
    traducciones[0];
  return { nombre: t?.name ?? 'Servicio', descripcion: t?.description ?? null };
}

export interface Tarifa {
  importe: number;
  duracion: number;
  moneda: string;
}

/** Tarifa base (la más corta) y si hay varias. */
export function tarifaBase(precios: Array<{ amount: number; duration: number; currency: string | null }>, monedaPais: string): {
  base: Tarifa | null;
  todas: Tarifa[];
} {
  const todas = precios
    .filter((p) => p.duration > 0 && p.amount >= 0)
    .map((p) => ({ importe: p.amount, duracion: p.duration, moneda: (p.currency || monedaPais || 'EUR').toUpperCase() }))
    .sort((a, b) => a.duracion - b.duracion || a.importe - b.importe);
  return { base: todas[0] ?? null, todas };
}

/** Relación servicio-sede-profesional que de verdad se puede reservar. */
export const RELACION_RESERVABLE: Prisma.ServiceSedeProfesionalWhereInput = {
  profesionalId: { not: null },
  profesional: { is: { state: ClientState.enabled } },
  sede: { is: { empresa: { is: { bloqueada: false } } } },
};

export interface OpcionBuscada {
  sedeId: number;
  sede: string;
  empresa: string | null;
  direccion: string | null;
  ciudad: string | null;
  distanciaKm: number | null;
  imagen: string | null;
  valoracion: number | null;
  servicioId: number;
  servicio: string;
  descripcion: string | null;
  categoria: string | null;
  tarifa: Tarifa;
  variasTarifas: boolean;
}

@Injectable()
export class CatalogoAsistenteService {
  constructor(private readonly prisma: PrismaService) {}

  /** Valoración media (reseñas aprobadas) de varias sedes a la vez. */
  async valoraciones(sedeIds: number[]): Promise<Map<number, number>> {
    if (sedeIds.length === 0) return new Map();
    const filas = await this.prisma.resena.groupBy({
      by: ['sedeId'],
      where: { sedeId: { in: sedeIds }, aprobado: true },
      _avg: { calificacion: true },
    });
    const mapa = new Map<number, number>();
    for (const f of filas) {
      if (f.sedeId != null && f._avg.calificacion != null) {
        mapa.set(f.sedeId, Math.round(f._avg.calificacion * 10) / 10);
      }
    }
    return mapa;
  }

  private filtroCiudad(ciudad?: string | null): Prisma.SedeWhereInput | undefined {
    const c = ciudad?.trim();
    if (!c) return undefined;
    const contiene = { contains: c, mode: 'insensitive' as const };
    return {
      OR: [{ provincia: contiene }, { municipio: contiene }, { localidad: contiene }, { direccion: contiene }, { nombre: contiene }],
    };
  }

  private async serviciosQueCoinciden(texto: string, idioma: Idioma, ciudad?: string | null) {
    const filtroSede = this.filtroCiudad(ciudad);
    const relacion: Prisma.ServiceSedeProfesionalWhereInput = filtroSede
      ? { ...RELACION_RESERVABLE, sede: { is: { empresa: { is: { bloqueada: false } }, ...filtroSede } } }
      : RELACION_RESERVABLE;

    const buscar = (terminos: string[]) =>
      this.prisma.service.findMany({
        where: {
          interno: false,
          OR: terminos.map((t) => ({
            translations: {
              some: {
                OR: [
                  { name: { contains: t, mode: 'insensitive' as const } },
                  { description: { contains: t, mode: 'insensitive' as const } },
                ],
              },
            },
          })),
          serviceSedeProfesional: { some: relacion },
        },
        take: 40,
        select: {
          id: true,
          imagenes: true,
          translations: { select: { language: true, name: true, description: true } },
          prices: { select: { amount: true, duration: true, currency: true } },
          category: { select: { translations: { select: { language: true, name: true } } } },
          serviceSedeProfesional: {
            where: relacion,
            select: {
              sede: {
                select: {
                  id: true,
                  nombre: true,
                  direccion: true,
                  provincia: true,
                  municipio: true,
                  localidad: true,
                  latitud: true,
                  longitud: true,
                  imagenes: true,
                  empresa: { select: { nombre: true, logo: true, country: { select: { moneda: true } } } },
                },
              },
            },
          },
        },
      });

    /* Primero la frase entera; si no hay nada, palabra a palabra. */
    let servicios = await buscar([texto]);
    if (servicios.length === 0) {
      const palabras = texto
        .split(/\s+/)
        .map((p) => p.trim())
        .filter((p) => p.length >= 4);
      if (palabras.length > 1) servicios = await buscar(palabras);
    }
    return servicios;
  }

  /**
   * Opciones (servicio + sede) para lo que busca el usuario, ordenadas
   * por cercanía si se sabe dónde está, y si no por valoración.
   */
  async buscarServicios(params: {
    texto: string;
    ciudad?: string | null;
    idioma: Idioma;
    lat?: number | null;
    lng?: number | null;
    maximo?: number;
  }): Promise<{ opciones: OpcionBuscada[]; sedesPorNombre: Array<{ sedeId: number; sede: string; empresa: string | null; direccion: string | null }> }> {
    const texto = recortar(params.texto, 80);
    if (!texto) return { opciones: [], sedesPorNombre: [] };

    const [servicios, sedes] = await Promise.all([
      this.serviciosQueCoinciden(texto, params.idioma, params.ciudad),
      this.prisma.sede.findMany({
        where: {
          empresa: { is: { bloqueada: false } },
          OR: [
            { nombre: { contains: texto, mode: 'insensitive' } },
            { empresa: { is: { nombre: { contains: texto, mode: 'insensitive' } } } },
          ],
          ...(this.filtroCiudad(params.ciudad) ? { AND: [this.filtroCiudad(params.ciudad)!] } : {}),
        },
        take: 5,
        select: { id: true, nombre: true, direccion: true, empresa: { select: { nombre: true } } },
      }),
    ]);

    const opciones: OpcionBuscada[] = [];
    const vistos = new Set<string>();
    for (const s of servicios) {
      const { nombre, descripcion } = traducir(s.translations, params.idioma);
      const categoria = s.category ? traducir(s.category.translations, params.idioma).nombre : null;
      for (const rel of s.serviceSedeProfesional) {
        const sede = rel.sede;
        const clave = `${sede.id}-${s.id}`;
        if (vistos.has(clave)) continue;
        vistos.add(clave);
        const { base, todas } = tarifaBase(s.prices, sede.empresa?.country?.moneda ?? 'EUR');
        if (!base) continue;
        const distancia =
          params.lat != null && params.lng != null && sede.latitud != null && sede.longitud != null
            ? distanciaKm(params.lat, params.lng, sede.latitud, sede.longitud)
            : null;
        opciones.push({
          sedeId: sede.id,
          sede: sede.nombre,
          empresa: sede.empresa?.nombre ?? null,
          direccion: sede.direccion ?? null,
          ciudad: sede.localidad || sede.municipio || sede.provincia || null,
          distanciaKm: distancia,
          imagen: s.imagenes?.[0] ?? sede.imagenes?.[0] ?? sede.empresa?.logo ?? null,
          valoracion: null,
          servicioId: s.id,
          servicio: nombre,
          descripcion: descripcion ? recortar(descripcion, 140) : null,
          categoria,
          tarifa: base,
          variasTarifas: todas.length > 1,
        });
      }
    }

    const valoraciones = await this.valoraciones([...new Set(opciones.map((o) => o.sedeId))]);
    for (const o of opciones) o.valoracion = valoraciones.get(o.sedeId) ?? null;

    opciones.sort((a, b) => {
      if (a.distanciaKm != null && b.distanciaKm != null && Math.abs(a.distanciaKm - b.distanciaKm) > 0.3) {
        return a.distanciaKm - b.distanciaKm;
      }
      if (a.distanciaKm != null && b.distanciaKm == null) return -1;
      if (a.distanciaKm == null && b.distanciaKm != null) return 1;
      return (b.valoracion ?? 0) - (a.valoracion ?? 0) || a.tarifa.importe - b.tarifa.importe;
    });

    return {
      opciones: opciones.slice(0, params.maximo ?? 6),
      sedesPorNombre: sedes.map((s) => ({
        sedeId: s.id,
        sede: s.nombre,
        empresa: s.empresa?.nombre ?? null,
        direccion: s.direccion ?? null,
      })),
    };
  }

  /** Ficha de una sede con su carta de servicios reservables. */
  async verSede(sedeId: number, idioma: Idioma) {
    const sede = await this.prisma.sede.findFirst({
      where: { id: sedeId, empresa: { is: { bloqueada: false } } },
      select: {
        id: true,
        nombre: true,
        direccion: true,
        telefono: true,
        imagenes: true,
        horario: true,
        HorarioSede: { select: { diaSemana: true, horaApertura: true, horaCierre: true, activo: true } },
        empresa: { select: { nombre: true, descripcion: true, logo: true, country: { select: { moneda: true } } } },
      },
    });
    if (!sede) return null;

    const relaciones = await this.prisma.serviceSedeProfesional.findMany({
      where: { ...RELACION_RESERVABLE, sedeId, service: { is: { interno: false } } },
      select: {
        profesional: { select: { id: true, nombre: true } },
        service: {
          select: {
            id: true,
            translations: { select: { language: true, name: true, description: true } },
            prices: { select: { amount: true, duration: true, currency: true } },
            category: { select: { translations: { select: { language: true, name: true } } } },
          },
        },
      },
    });

    const moneda = sede.empresa?.country?.moneda ?? 'EUR';
    const servicios = new Map<number, { servicioId: number; nombre: string; categoria: string | null; tarifa: Tarifa; variasTarifas: boolean; profesionales: string[] }>();
    const profesionales = new Map<number, string>();
    for (const r of relaciones) {
      if (r.profesional) profesionales.set(r.profesional.id, r.profesional.nombre);
      const s = r.service;
      const ya = servicios.get(s.id);
      if (ya) {
        if (r.profesional && !ya.profesionales.includes(r.profesional.nombre)) ya.profesionales.push(r.profesional.nombre);
        continue;
      }
      const { base, todas } = tarifaBase(s.prices, moneda);
      if (!base) continue;
      servicios.set(s.id, {
        servicioId: s.id,
        nombre: traducir(s.translations, idioma).nombre,
        categoria: s.category ? traducir(s.category.translations, idioma).nombre : null,
        tarifa: base,
        variasTarifas: todas.length > 1,
        profesionales: r.profesional ? [r.profesional.nombre] : [],
      });
    }

    const valoracion = (await this.valoraciones([sede.id])).get(sede.id) ?? null;
    const lista = [...servicios.values()].sort((a, b) => (a.categoria ?? '').localeCompare(b.categoria ?? '') || a.nombre.localeCompare(b.nombre));

    return {
      sedeId: sede.id,
      nombre: sede.nombre,
      empresa: sede.empresa?.nombre ?? null,
      descripcion: sede.empresa?.descripcion ? recortar(sede.empresa.descripcion, 200) : null,
      direccion: sede.direccion ?? null,
      telefono: sede.telefono ?? null,
      imagen: sede.imagenes?.[0] ?? sede.empresa?.logo ?? null,
      valoracion,
      horario: resumenSemanal(sede.HorarioSede, sede.horario),
      profesionales: [...profesionales.entries()].map(([id, nombre]) => ({ id, nombre })),
      servicios: lista.map((s) => ({
        ...s,
        precio: `${s.variasTarifas ? (idioma === 'en' ? 'from ' : 'desde ') : ''}${formatearPrecio(s.tarifa.importe, s.tarifa.moneda, idioma)}`,
        duracion: duracionLegible(s.tarifa.duracion),
      })),
    };
  }

}
