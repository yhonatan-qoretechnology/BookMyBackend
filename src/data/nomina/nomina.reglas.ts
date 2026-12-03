/* ============================================================
   Reglas de nómina por país — cálculo de un mes de un empleado
   ------------------------------------------------------------
   Solo lo que paga y descuenta el TRABAJADOR en su recibo (lo que
   el negocio le transfiere). Las cargas de la empresa (CO: ARL,
   caja, cesantías…; ES: cuota patronal) no salen aquí.

   COLOMBIA (2026)
   · SMMLV $1.750.905 y auxilio de transporte $249.095 (Decretos
     1469 y 1470 de 2025, mantenidos por el 0159 de 2026). El
     auxilio es para quien devenga hasta 2 SMMLV; no cotiza.
   · Descuentos sobre el IBC (salario + comisiones): salud 4 % y
     pensión 4 %; Fondo de Solidaridad Pensional 1 % desde 4 SMMLV.
   · Prima de servicios: medio salario (con comisiones y auxilio) en
     junio y en diciembre, por semestre completo trabajado.

   ESPAÑA (2026, Orden PJC/297/2026)
   · Trabajador: contingencias comunes 4,70 %, desempleo 1,55 %
     (indefinido), formación profesional 0,10 % y MEI 0,15 % sobre
     la base de cotización (mensual + prorrata de pagas extra).
   · IRPF: el % que indique la gestoría para cada empleado.
   · Con 14 pagas, junio y diciembre llevan una paga extra (ya
     cotizada por la prorrata, por eso no vuelve a cotizar).

   OTROS PAÍSES: salario + comisiones, sin descuentos automáticos.

   Cambiar un valor por año = cambiar la tabla de abajo.
============================================================ */

export interface ConfigEmpleado {
  salarioBase: number;
  comisionPct: number;
  pagasAnuales: number;
  retencionIrpf: number;
}

export interface LineaNomina {
  concepto: string;
  tipo: 'DEVENGO' | 'DEDUCCION';
  base?: number;
  pct?: number;
  valor: number;
}

export interface CalculoNomina {
  salarioBase: number;
  comisiones: number;
  otrosDevengos: number;
  devengado: number;
  deducciones: number;
  neto: number;
  detalle: LineaNomina[];
}

export const COLOMBIA = {
  anio: 2026,
  smmlv: 1_750_905,
  auxilioTransporte: 249_095,
  salud: 4,
  pension: 4,
  fsp: 1,
};

export const ESPANA = {
  anio: 2026,
  contingenciasComunes: 4.7,
  desempleo: 1.55,
  formacion: 0.1,
  mei: 0.15,
};

const r = (n: number, decimales: number) => {
  const f = 10 ** decimales;
  return Math.round(n * f) / f;
};

/**
 * @param pais      ISO del país del negocio (CO, ES…)
 * @param periodo   AAAA-MM
 * @param ventas    Servicios cobrados que atendió en el mes (para la comisión)
 * @param decimales Decimales de la moneda (COP 0, EUR 2)
 */
export function calcularNomina(
  pais: string,
  periodo: string,
  cfg: ConfigEmpleado,
  ventas: number,
  decimales: number,
): CalculoNomina {
  const mes = Number(periodo.slice(5, 7));
  const base = r(Math.max(0, cfg.salarioBase || 0), decimales);
  const comisiones = r((Math.max(0, ventas) * Math.max(0, cfg.comisionPct || 0)) / 100, decimales);
  const detalle: LineaNomina[] = [{ concepto: 'Salario base', tipo: 'DEVENGO', valor: base }];
  if (comisiones > 0) {
    detalle.push({ concepto: 'Comisiones', tipo: 'DEVENGO', base: r(ventas, decimales), pct: cfg.comisionPct, valor: comisiones });
  }
  let otros = 0;
  const deduccion = (concepto: string, b: number, pct: number) => {
    const valor = r((b * pct) / 100, decimales);
    if (valor > 0) detalle.push({ concepto, tipo: 'DEDUCCION', base: r(b, decimales), pct, valor });
    return valor;
  };
  let deducciones = 0;

  if (pais === 'CO') {
    const c = COLOMBIA;
    const salarial = base + comisiones;
    const aux = salarial > 0 && salarial <= 2 * c.smmlv ? c.auxilioTransporte : 0;
    if (aux) {
      detalle.push({ concepto: 'Auxilio de transporte', tipo: 'DEVENGO', valor: aux });
      otros += aux;
    }
    if (mes === 6 || mes === 12) {
      /* Base de la prima: salario + lo variable del mes + auxilio (art. 306 CST) */
      const prima = r((base + comisiones + aux) / 2, decimales);
      if (prima > 0) {
        detalle.push({ concepto: mes === 6 ? 'Prima de servicios (1.er semestre)' : 'Prima de servicios (2.º semestre)', tipo: 'DEVENGO', valor: prima });
        otros += prima;
      }
    }
    /* El IBC no baja de un SMMLV (si trabaja el mes completo) */
    const ibc = salarial > 0 ? Math.max(salarial, c.smmlv) : 0;
    deducciones += deduccion('Salud (4 %)', ibc, c.salud);
    deducciones += deduccion('Pensión (4 %)', ibc, c.pension);
    if (ibc >= 4 * c.smmlv) deducciones += deduccion('Fondo de Solidaridad Pensional (1 %)', ibc, c.fsp);
  } else if (pais === 'ES') {
    const e = ESPANA;
    const catorce = (cfg.pagasAnuales || 12) >= 14;
    if (catorce && (mes === 6 || mes === 12)) {
      detalle.push({ concepto: mes === 6 ? 'Paga extra de verano' : 'Paga extra de Navidad', tipo: 'DEVENGO', valor: base });
      otros += base;
    }
    /* Base de cotización: lo del mes + la prorrata de las dos pagas extra */
    const baseCot = base + comisiones + (catorce ? (base * 2) / 12 : 0);
    deducciones += deduccion('Contingencias comunes (4,70 %)', baseCot, e.contingenciasComunes);
    deducciones += deduccion('Desempleo (1,55 %)', baseCot, e.desempleo);
    deducciones += deduccion('Formación profesional (0,10 %)', baseCot, e.formacion);
    deducciones += deduccion('MEI (0,15 %)', baseCot, e.mei);
    const sujeto = base + comisiones + otros;
    if (cfg.retencionIrpf > 0) deducciones += deduccion(`IRPF (${cfg.retencionIrpf} %)`, sujeto, cfg.retencionIrpf);
  }

  const devengado = r(base + comisiones + otros, decimales);
  deducciones = r(deducciones, decimales);
  return {
    salarioBase: base,
    comisiones,
    otrosDevengos: r(otros, decimales),
    devengado,
    deducciones,
    neto: r(devengado - deducciones, decimales),
    detalle,
  };
}
