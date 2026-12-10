import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, Role } from '@prisma/client';
import { validateRequest } from 'twilio';
import { PrismaService } from 'src/prisma/prisma.service';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';

export const ESTADOS_PROSPECTO = ['NUEVO', 'CONTACTADO', 'EN_PROCESO', 'CONVERTIDO'] as const;
export const ORIGENES_PROSPECTO = ['WHATSAPP', 'MANUAL', 'WEB', 'REDES', 'REFERIDO', 'OTRO'] as const;

export interface DatosProspecto {
  nombre?: string;
  telefono?: string | null;
  email?: string | null;
  nota?: string | null;
  origen?: string;
  estado?: string;
  orden?: number;
}

const limpiarTelefono = (t?: string | null) => {
  const s = (t || '').replace(/^whatsapp:/i, '').replace(/[^\d+]/g, '');
  return s || null;
};

@Injectable()
export class ProspectoService {
  private readonly logger = new Logger(ProspectoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /**
   * De quién son los prospectos: el superadmin ve los de Bookmy (empresaId
   * null) o los de una empresa si la elige; el dueño, los de su negocio.
   */
  private async empresaDe(user: AuthenticatedUser, empresaId?: number): Promise<number | null> {
    if (user.role === Role.SUPER_ADMIN) return empresaId ?? null;
    if (user.role === Role.COMPANY_ADMIN && user.empresaId) return user.empresaId;
    if (user.role === Role.BRANCH_ADMIN && user.sedeId) {
      const sede = await this.prisma.sede.findUnique({ where: { id: user.sedeId }, select: { empresaId: true } });
      if (sede?.empresaId) return sede.empresaId;
    }
    throw new ForbiddenException('No tienes acceso a los prospectos.');
  }

  private async enAlcance(user: AuthenticatedUser, id: number) {
    const p = await this.prisma.prospecto.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('El prospecto no existe.');
    if (user.role === Role.SUPER_ADMIN) return p;
    const mia = await this.empresaDe(user);
    if (p.empresaId !== mia) throw new ForbiddenException('Este prospecto no es de tu negocio.');
    return p;
  }

  private validar(d: DatosProspecto, parcial: boolean) {
    const data: Prisma.ProspectoUncheckedUpdateInput = {};
    if (d.nombre !== undefined || !parcial) {
      const nombre = String(d.nombre ?? '').trim();
      if (nombre.length < 2) throw new BadRequestException('Escribe el nombre del prospecto.');
      data.nombre = nombre.slice(0, 120);
    }
    if (d.telefono !== undefined) data.telefono = limpiarTelefono(d.telefono)?.slice(0, 30) ?? null;
    if (d.email !== undefined) {
      const email = (d.email || '').trim().toLowerCase();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new BadRequestException('El correo no es válido.');
      data.email = email || null;
    }
    if (d.nota !== undefined) data.nota = (d.nota || '').trim().slice(0, 500) || null;
    if (d.origen !== undefined) {
      if (!(ORIGENES_PROSPECTO as readonly string[]).includes(d.origen)) throw new BadRequestException('Origen no válido.');
      data.origen = d.origen;
    }
    if (d.estado !== undefined) {
      if (!(ESTADOS_PROSPECTO as readonly string[]).includes(d.estado)) throw new BadRequestException('Estado no válido.');
      data.estado = d.estado;
      if (d.estado === 'CONTACTADO' || d.estado === 'EN_PROCESO') data.ultimoContacto = new Date();
    }
    if (d.orden !== undefined && Number.isFinite(Number(d.orden))) data.orden = Number(d.orden);
    return data;
  }

  async listar(user: AuthenticatedUser, empresaId?: number) {
    const id = await this.empresaDe(user, empresaId);
    return this.prisma.prospecto.findMany({
      where: { empresaId: id },
      orderBy: [{ estado: 'asc' }, { orden: 'asc' }, { createdAt: 'desc' }],
      take: 2000,
    });
  }

  async crear(user: AuthenticatedUser, d: DatosProspecto, empresaId?: number) {
    const id = await this.empresaDe(user, empresaId);
    const data = this.validar({ origen: 'MANUAL', estado: 'NUEVO', ...d }, false);
    if (data.telefono) {
      const ya = await this.prisma.prospecto.findFirst({ where: { empresaId: id, telefono: data.telefono as string } });
      if (ya) throw new BadRequestException(`Ya hay un prospecto con ese teléfono: ${ya.nombre}.`);
    }
    const primero = await this.prisma.prospecto.findFirst({
      where: { empresaId: id, estado: (data.estado as string) ?? 'NUEVO' },
      orderBy: { orden: 'asc' },
      select: { orden: true },
    });
    return this.prisma.prospecto.create({
      data: {
        ...(data as Prisma.ProspectoUncheckedCreateInput),
        empresaId: id,
        orden: (primero?.orden ?? 1000) - 1,
        creadoPor: user.userId,
      },
    });
  }

  async actualizar(user: AuthenticatedUser, id: number, d: DatosProspecto) {
    await this.enAlcance(user, id);
    return this.prisma.prospecto.update({ where: { id }, data: this.validar(d, true) });
  }

  async borrar(user: AuthenticatedUser, id: number) {
    await this.enAlcance(user, id);
    await this.prisma.prospecto.delete({ where: { id } });
    return { borrado: true };
  }

  /**
   * Mensaje entrante de WhatsApp (webhook de Twilio). Quien escribe al
   * número de Bookmy entra como prospecto NUEVO de Bookmy; si ya existía,
   * se actualiza la nota y la fecha. Se comprueba la firma de Twilio.
   */
  async desdeWhatsapp(firma: string | undefined, url: string, cuerpo: Record<string, string>) {
    const token = this.config.get<string>('TWILIO_AUTH_TOKEN');
    if (!token) throw new ForbiddenException('WhatsApp sin configurar.');
    if (!firma || !validateRequest(token, firma, url, cuerpo)) throw new ForbiddenException('Firma de Twilio no válida.');

    const telefono = limpiarTelefono(cuerpo.From);
    if (!telefono) return { ok: true };
    const nombre = (cuerpo.ProfileName || '').trim().slice(0, 120) || telefono;
    const nota = (cuerpo.Body || '').trim().slice(0, 500) || null;
    const ya = await this.prisma.prospecto.findFirst({ where: { empresaId: null, telefono } });
    if (ya) {
      await this.prisma.prospecto.update({ where: { id: ya.id }, data: { ...(nota && { nota }), ultimoContacto: new Date() } });
    } else {
      const primero = await this.prisma.prospecto.findFirst({ where: { empresaId: null, estado: 'NUEVO' }, orderBy: { orden: 'asc' }, select: { orden: true } });
      await this.prisma.prospecto.create({
        data: { empresaId: null, nombre, telefono, nota, origen: 'WHATSAPP', estado: 'NUEVO', orden: (primero?.orden ?? 1000) - 1, ultimoContacto: new Date() },
      });
    }
    this.logger.log(`Prospecto por WhatsApp: ${telefono}`);
    return { ok: true };
  }
}
