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

/**
 * Lo que cada empresa puede ajustar desde Nómina → Configuración. Lo que
 * no ponga sale de las tablas de arriba (valores oficiales 2026).
 */
export interface AjustesNomina {
  /* Colombia */
  salud?: number;
  pension?: number;
  fsp?: number;
  smmlv?: number;
  auxilioTransporte?: number;
  /** Prima de servicios en junio y diciembre (por defecto sí) */
  prima?: boolean;
  /* España */
  contingenciasComunes?: number;
  desempleo?: number;
  formacion?: number;
  mei?: number;
  /** Descuentos o pagos propios de la empresa (p. ej. «Fondo de empleados 2 %», «Bono 50.000») */
  otros?: { concepto: string; tipo: 'DEVENGO' | 'DEDUCCION'; pct?: number; valor?: number }[];
}

/** Los valores efectivos de un país: los oficiales con lo que haya cambiado la empresa. */
export function valoresPais(pais: string, a: AjustesNomina = {}) {
  if (pais === 'CO') {
    return {
      salud: a.salud ?? COLOMBIA.salud,
      pension: a.pension ?? COLOMBIA.pension,
      fsp: a.fsp ?? COLOMBIA.fsp,
      smmlv: a.smmlv ?? COLOMBIA.smmlv,
      auxilioTransporte: a.auxilioTransporte ?? COLOMBIA.auxilioTransporte,
      prima: a.prima ?? true,
    };
  }
  if (pais === 'ES') {
    return {
      contingenciasComunes: a.contingenciasComunes ?? ESPANA.contingenciasComunes,
      desempleo: a.desempleo ?? ESPANA.desempleo,
      formacion: a.formacion ?? ESPANA.formacion,
      mei: a.mei ?? ESPANA.mei,
    };
  }
  return {};
}

const pctTexto = (n: number) => `${String(n).replace('.', ',')} %`;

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
  ajustes: AjustesNomina = {},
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
    const c = valoresPais('CO', ajustes) as ReturnType<typeof valoresPais> & typeof COLOMBIA & { prima: boolean };
    const salarial = base + comisiones;
    const aux = salarial > 0 && salarial <= 2 * c.smmlv ? c.auxilioTransporte : 0;
    if (aux) {
      detalle.push({ concepto: 'Auxilio de transporte', tipo: 'DEVENGO', valor: aux });
      otros += aux;
    }
    if (c.prima && (mes === 6 || mes === 12)) {
      /* Base de la prima: salario + lo variable del mes + auxilio (art. 306 CST) */
      const prima = r((base + comisiones + aux) / 2, decimales);
      if (prima > 0) {
        detalle.push({ concepto: mes === 6 ? 'Prima de servicios (1.er semestre)' : 'Prima de servicios (2.º semestre)', tipo: 'DEVENGO', valor: prima });
        otros += prima;
      }
    }
    /* El IBC no baja de un SMMLV (si trabaja el mes completo) */
    const ibc = salarial > 0 ? Math.max(salarial, c.smmlv) : 0;
    deducciones += deduccion(`Salud (${pctTexto(c.salud)})`, ibc, c.salud);
    deducciones += deduccion(`Pensión (${pctTexto(c.pension)})`, ibc, c.pension);
    if (ibc >= 4 * c.smmlv) deducciones += deduccion(`Fondo de Solidaridad Pensional (${pctTexto(c.fsp)})`, ibc, c.fsp);
  } else if (pais === 'ES') {
    const e = valoresPais('ES', ajustes) as typeof ESPANA;
    const catorce = (cfg.pagasAnuales || 12) >= 14;
    if (catorce && (mes === 6 || mes === 12)) {
      detalle.push({ concepto: mes === 6 ? 'Paga extra de verano' : 'Paga extra de Navidad', tipo: 'DEVENGO', valor: base });
      otros += base;
    }
    /* Base de cotización: lo del mes + la prorrata de las dos pagas extra */
    const baseCot = base + comisiones + (catorce ? (base * 2) / 12 : 0);
    deducciones += deduccion(`Contingencias comunes (${pctTexto(e.contingenciasComunes)})`, baseCot, e.contingenciasComunes);
    deducciones += deduccion(`Desempleo (${pctTexto(e.desempleo)})`, baseCot, e.desempleo);
    deducciones += deduccion(`Formación profesional (${pctTexto(e.formacion)})`, baseCot, e.formacion);
    deducciones += deduccion(`MEI (${pctTexto(e.mei)})`, baseCot, e.mei);
    const sujeto = base + comisiones + otros;
    if (cfg.retencionIrpf > 0) deducciones += deduccion(`IRPF (${cfg.retencionIrpf} %)`, sujeto, cfg.retencionIrpf);
  }

  /* Conceptos propios de la empresa: % sobre el salario + comisiones, o un valor fijo */
  for (const o of ajustes.otros ?? []) {
    const sobre = base + comisiones;
    const valor = r(o.pct != null ? (sobre * o.pct) / 100 : Math.max(0, o.valor ?? 0), decimales);
    if (valor <= 0) continue;
    detalle.push({ concepto: o.concepto, tipo: o.tipo, ...(o.pct != null && { base: r(sobre, decimales), pct: o.pct }), valor });
    if (o.tipo === 'DEDUCCION') deducciones += valor;
    else otros += valor;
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
