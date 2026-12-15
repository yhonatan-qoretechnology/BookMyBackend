import { ACTIVO_POR_DEFECTO, AsistenteConfigService } from './config.service';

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
