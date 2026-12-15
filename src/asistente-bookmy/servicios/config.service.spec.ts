import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ACTIVO_POR_DEFECTO,
  AsistenteConfigService,
  SUGERENCIAS_POR_DEFECTO,
} from './config.service';

/** Servicio con la fila de preferencia que se le pase (o ninguna). */
function crear(fila: { activo: boolean } | null) {
  const prisma = { asistentePreferencia: { findUnique: jest.fn().mockResolvedValue(fila) } };
  const entorno = { get: jest.fn().mockReturnValue(undefined) };
  return new AsistenteConfigService(prisma as any, entorno as any);
}

describe('AsistenteConfigService.preferencia', () => {
  it('sin elegir nada, viene apagado: cada persona lo activa en la app', async () => {
    expect(ACTIVO_POR_DEFECTO).toBe(false);
    expect(await crear(null).preferencia(7)).toBe(false);
  });

  it('respeta lo que eligió el usuario', async () => {
    expect(await crear({ activo: true }).preferencia(7)).toBe(true);
    expect(await crear({ activo: false }).preferencia(7)).toBe(false);
  });
});

describe('AsistenteConfigService.estadoSoloClientes', () => {
  it('no disponible ni activo, con los textos del panel y sin leer preferencias', async () => {
    const fila = {
      id: 1,
      activo: true,
      nombre: 'Asistente Bookmy',
      saludo: '¡Hola!',
      sugerencias: [],
    };
    const prisma = {
      asistenteBookmyConfig: { upsert: jest.fn().mockResolvedValue(fila) },
      asistentePreferencia: { findUnique: jest.fn() },
    };
    const entorno = { get: jest.fn().mockReturnValue('clave') };
    const servicio = new AsistenteConfigService(
      prisma as unknown as PrismaService,
      entorno as unknown as ConfigService,
    );

    expect(await servicio.estadoSoloClientes()).toEqual({
      disponible: false,
      activo: false,
      nombre: 'Asistente Bookmy',
      saludo: '¡Hola!',
      sugerencias: SUGERENCIAS_POR_DEFECTO,
      motivo: 'solo_clientes',
    });
    expect(prisma.asistentePreferencia.findUnique).not.toHaveBeenCalled();
  });
});
