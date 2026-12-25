/* @nestjs/event-emitter solo trae ESM y Jest (CommonJS) no lo carga. */
jest.mock('@nestjs/event-emitter', () => ({ EventEmitter2: class {} }));

import { EventEmitter2 } from '@nestjs/event-emitter';
import { Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ActividadService } from './actividad.service';

function montar() {
  const prisma = {
    actividadPanel: { create: jest.fn().mockResolvedValue({}) },
  };
  const eventos = { emit: jest.fn() };
  const servicio = new ActividadService(
    prisma as unknown as PrismaService,
    eventos as unknown as EventEmitter2,
  );
  const registrar = (metodo: string, ruta: string) =>
    servicio.registrar({
      user: { userId: 7, email: 'lucia@ejemplo.es', role: Role.CLIENT },
      metodo,
      ruta,
      respuesta: { ok: true },
    });
  return { prisma, eventos, registrar };
}

describe('ActividadService · rutas ignoradas', () => {
  it.each([
    ['POST', '/asistente-bookmy/chat'],
    ['PUT', '/asistente-bookmy/preferencia'],
    ['POST', '/asistente-bookmy/conversacion/nueva'],
    ['PUT', '/asistente-bookmy/admin/config'],
    ['POST', '/api/assistant/chat'],
    ['POST', '/api/assistant/chat/test'],
  ])('%s %s no cuenta como actividad', async (metodo, ruta) => {
    const { prisma, eventos, registrar } = montar();
    await registrar(metodo, ruta);
    expect(prisma.actividadPanel.create).not.toHaveBeenCalled();
    expect(eventos.emit).not.toHaveBeenCalled();
  });

  it('el resto de rutas se sigue registrando', async () => {
    const { prisma, eventos, registrar } = montar();
    await registrar('POST', '/clients');
    expect(prisma.actividadPanel.create).toHaveBeenCalledTimes(1);
    expect(eventos.emit).toHaveBeenCalledTimes(1);
  });
});
