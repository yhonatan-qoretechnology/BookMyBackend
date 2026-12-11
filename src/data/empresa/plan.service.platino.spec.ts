import { PlanEmpresa, Role } from '@prisma/client';
import { PlanService } from './plan.service';

const base = { plan: PlanEmpresa.FREE, trialEndsAt: null, trialUsed: false };
const enDias = (n: number) => new Date(Date.now() + n * 86_400_000);

describe('PlanService · Bookmy Platino', () => {
  const servicio = new PlanService({} as any);

  it('sin Platino, nada cambia para un negocio Free', () => {
    const estado = servicio.estado(base);
    expect(estado.platino).toBe(false);
    expect(estado.platinoHasta).toBeNull();
    expect(estado.planEfectivo).toBe(PlanEmpresa.FREE);
  });

  it('Platino sin fecha de fin está activo e incluye Pro', () => {
    const estado = servicio.estado({ ...base, platino: true, platinoHasta: null });
    expect(estado.platino).toBe(true);
    expect(estado.platinoHasta).toBeNull();
    expect(estado.planEfectivo).toBe(PlanEmpresa.PRO);
    /* Lo contratado no se toca: sigue diciendo lo que paga de Pro. */
    expect(estado.plan).toBe(PlanEmpresa.FREE);
  });

  it('con fecha futura sigue activo y la devuelve', () => {
    const fin = enDias(10);
    const estado = servicio.estado({ ...base, platino: true, platinoHasta: fin });
    expect(estado.platino).toBe(true);
    expect(estado.platinoHasta).toBe(fin.toISOString());
  });

  it('caduca solo al pasar la fecha, y con él el Pro que traía', () => {
    const estado = servicio.estado({ ...base, platino: true, platinoHasta: enDias(-1) });
    expect(estado.platino).toBe(false);
    expect(estado.platinoHasta).toBeNull();
    expect(estado.planEfectivo).toBe(PlanEmpresa.FREE);
  });

  it('una fecha sin el interruptor encendido no da Platino', () => {
    const estado = servicio.estado({ ...base, platino: false, platinoHasta: enDias(10) });
    expect(estado.platino).toBe(false);
  });

  describe('exigirPlatino', () => {
    const con = (empresa: object) =>
      new PlanService({ empresa: { findUnique: async () => empresa } } as any);
    const dueno = { userId: 1, email: 'a@b.c', role: Role.COMPANY_ADMIN, empresaId: 7 };

    it('deja pasar al superadmin sin mirar ninguna empresa', async () => {
      await expect(
        servicio.exigirPlatino({ ...dueno, role: Role.SUPER_ADMIN, empresaId: null }, 'X'),
      ).resolves.toBeUndefined();
    });

    it('deja pasar al dueño de un negocio Platino', async () => {
      await expect(
        con({ ...base, platino: true, platinoHasta: null }).exigirPlatino(dueno, 'X'),
      ).resolves.toBeUndefined();
    });

    it('corta a un negocio Pro que no tiene Platino', async () => {
      await expect(
        con({ ...base, plan: PlanEmpresa.PRO, platino: false }).exigirPlatino(dueno, 'El centro documental'),
      ).rejects.toThrow('El centro documental forma parte de Bookmy Platino');
    });

    it('corta a quien no pertenece a ninguna empresa', async () => {
      await expect(
        servicio.exigirPlatino({ ...dueno, empresaId: null }, 'X'),
      ).rejects.toThrow('Bookmy Platino');
    });
  });
});
