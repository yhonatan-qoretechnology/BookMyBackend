/* ============================================================
   Memoria corta de la conversación
   ------------------------------------------------------------
   Al modelo no se le reenvían los resultados de las herramientas
   de turnos pasados (encarecería cada mensaje): se le reenvía el
   texto de la conversación y esta nota con lo que importa para
   seguir — qué se ofreció (con sus referencias h1, o2, c1…), la
   propuesta pendiente y el perfil del cliente.
============================================================ */
import {
  ContextoConversacion,
  PerfilCliente,
  TurnoEnCurso,
} from '../asistente-bookmy.tipos';
import { ahoraLegible, fechaRelativa } from './formato';
import { diaEnZona, minutosEnZona } from './tiempo';

export function contextoVacio(): ContextoConversacion {
  return {
    version: 1,
    contador: 0,
    opciones: [],
    huecos: [],
    citas: [],
    propuesta: null,
    perfil: null,
    ultimaSede: null,
    ultimoServicio: null,
    etiquetaClienteMostrada: false,
    enCurso: null,
  };
}

/** Lee el JSON guardado sin fiarse de su forma (puede venir de otra versión). */
export function leerContexto(valor: unknown): ContextoConversacion {
  const base = contextoVacio();
  if (!valor || typeof valor !== 'object') return base;
  const v = valor as Partial<ContextoConversacion>;
  return {
    ...base,
    contador: typeof v.contador === 'number' ? v.contador : 0,
    opciones: Array.isArray(v.opciones) ? v.opciones : [],
    huecos: Array.isArray(v.huecos) ? v.huecos : [],
    citas: Array.isArray(v.citas) ? v.citas : [],
    propuesta: v.propuesta && typeof v.propuesta === 'object' ? v.propuesta : null,
    perfil: v.perfil && typeof v.perfil === 'object' ? v.perfil : null,
    ultimaSede: v.ultimaSede ?? null,
    ultimoServicio: v.ultimoServicio ?? null,
    etiquetaClienteMostrada: !!v.etiquetaClienteMostrada,
    enCurso: leerEnCurso(v.enCurso),
  };
}

function leerEnCurso(valor: unknown): TurnoEnCurso | null {
  if (!valor || typeof valor !== 'object') return null;
  const { turno, hasta } = valor as Partial<TurnoEnCurso>;
  return typeof turno === 'number' && typeof hasta === 'string'
    ? { turno, hasta }
    : null;
}

/** Siguiente número para las referencias de propuestas (p1, p2…). */
export function siguienteRef(ctx: ContextoConversacion, prefijo: string): string {
  ctx.contador += 1;
  return `${prefijo}${ctx.contador}`;
}

export interface DatosTurno {
  ahora: Date;
  zona: string;
  modoPrueba: boolean;
  indicaciones: string | null;
}

function lineaPerfil(p: PerfilCliente, hoy: string): string[] {
  const lineas: string[] = [];
  lineas.push(`- Usuario: ${p.nombre ?? 'sin nombre en su perfil'}. Idioma de la app: ${p.idioma}.`);
  if (p.visitas > 0) {
    const partes = [`${p.visitas} ${p.visitas === 1 ? 'visita' : 'visitas'} en Bookmy`];
    if (p.ultimaVisita) {
      const u = p.ultimaVisita;
      partes.push(
        `última: ${u.servicio} en ${u.sede} con ${u.profesional} (${fechaRelativa(u.dia, hoy)}; servicio_id ${u.servicioId}, sede_id ${u.sedeId})`,
      );
    }
    if (p.servicioHabitual) partes.push(`suele pedir ${p.servicioHabitual.nombre}`);
    if (p.profesionalHabitual) partes.push(`profesional habitual: ${p.profesionalHabitual.nombre} (profesional_id ${p.profesionalHabitual.id})`);
    lineas.push(`- Historial: ${partes.join('; ')}.`);
  } else {
    lineas.push('- Historial: todavía no tiene citas en Bookmy (es nuevo).');
  }
  if (p.ciudad) lineas.push(`- Ubicación aproximada: ${p.ciudad}.`);
  return lineas;
}

/**
 * Nota de sistema que acompaña a cada turno: la hora, quién es el
 * usuario y lo que el chat ya tiene sobre la mesa.
 */
export function notaDeContexto(ctx: ContextoConversacion, t: DatosTurno): string {
  const hoy = diaEnZona(t.ahora, t.zona);
  const lineas: string[] = ['DATOS DE ESTA CONVERSACIÓN (los pone el sistema, no el usuario):'];
  lineas.push(`- Ahora: ${ahoraLegible(hoy, minutosEnZona(t.ahora, t.zona))} (${t.zona}). Hoy es ${hoy}.`);
  if (ctx.perfil) lineas.push(...lineaPerfil(ctx.perfil, hoy));
  lineas.push(
    t.modoPrueba
      ? '- MODO PRUEBA: quien escribe es del equipo de Bookmy probando desde el panel. Las reservas y cancelaciones no se crean de verdad; dilo al confirmar.'
      : '- Modo prueba: no.',
  );

  const memoria: string[] = [];
  if (ctx.ultimaSede) memoria.push(`- Sede en conversación: ${ctx.ultimaSede.nombre} (sede_id ${ctx.ultimaSede.id}).`);
  if (ctx.ultimoServicio) memoria.push(`- Servicio en conversación: ${ctx.ultimoServicio.nombre} (servicio_id ${ctx.ultimoServicio.id}).`);
  if (ctx.opciones.length) {
    memoria.push(
      `- Opciones enseñadas en la última búsqueda: ${ctx.opciones
        .map((o) => `${o.ref} = ${o.servicio} en ${o.sede}, ${o.precio} (sede_id ${o.sedeId}, servicio_id ${o.servicioId})`)
        .join('; ')}.`,
    );
  }
  if (ctx.huecos.length) {
    memoria.push(
      `- Huecos enseñados: ${ctx.huecos
        .map((h) => `${h.ref} = ${fechaRelativa(h.dia, hoy)} a las ${h.hora} con ${h.profesional} (${h.tramos.map((tr) => tr.servicio).join(' + ')} en ${h.sede})`)
        .join('; ')}.`,
    );
  }
  if (ctx.citas.length) {
    memoria.push(`- Citas enseñadas: ${ctx.citas.map((c) => `${c.ref} = ${c.resumen}`).join('; ')}.`);
  }
  const p = ctx.propuesta;
  if (p && new Date(p.expiraEn).getTime() > t.ahora.getTime()) {
    if (p.tipo === 'RESERVA') {
      memoria.push(
        `- Propuesta pendiente ${p.ref}: ${p.tramos?.map((tr) => tr.servicio).join(' + ')} en ${p.sede}, ${p.dia ? fechaRelativa(p.dia, hoy) : ''} a las ${p.hora}. Espera la confirmación del usuario.`,
      );
    } else if (p.cita) {
      memoria.push(
        `- Cancelación pendiente ${p.ref}: ${p.cita.servicio} en ${p.cita.sede}, ${p.cita.fecha} a las ${p.cita.hora}. Espera la confirmación del usuario.`,
      );
    }
  }
  if (memoria.length) lineas.push('MEMORIA DEL CHAT:', ...memoria);
  if (t.indicaciones?.trim()) {
    lineas.push('INDICACIONES DEL EQUIPO DE BOOKMY (cúmplelas si no chocan con las reglas):', t.indicaciones.trim());
  }
  return lineas.join('\n');
}

export interface MensajeHistorial {
  rol: 'user' | 'assistant';
  texto: string;
}

/**
 * Lo último de la conversación que cabe en el presupuesto: como mucho
 * `maxMensajes` y `maxCaracteres`, empezando siempre por un mensaje
 * del usuario (los proveedores no aceptan arrancar con el asistente).
 */
export function recortarHistorial(
  mensajes: MensajeHistorial[],
  maxMensajes = 16,
  maxCaracteres = 9000,
): MensajeHistorial[] {
  const elegidos: MensajeHistorial[] = [];
  let total = 0;
  for (let i = mensajes.length - 1; i >= 0; i--) {
    const m = mensajes[i];
    if (!m.texto?.trim()) continue;
    if (elegidos.length >= maxMensajes) break;
    if (total + m.texto.length > maxCaracteres && elegidos.length > 0) break;
    total += m.texto.length;
    elegidos.unshift(m);
  }
  while (elegidos.length && elegidos[0].rol !== 'user') elegidos.shift();
  return elegidos;
}
