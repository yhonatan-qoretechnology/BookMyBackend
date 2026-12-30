import { createHash } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import { LlmProvider } from '../providers/llm-provider.interface';
import {
  CanalDelFiltro,
  HERRAMIENTA_DEL_FILTRO,
  Tema,
  instruccionesDelFiltro,
  leerTema,
} from './filtro-tema';

export interface MensajeParaElFiltro {
  canal: CanalDelFiltro;
  /** Lo que acaba de escribir, entero. */
  texto: string;
  /**
   * Lo que se dijo antes, del más antiguo al último, entero y con las
   * preguntas que se cortaron: sin ello no se entiende «la segunda» ni
   * «venga, dímelo». Como mínimo, todo lo que vaya a ver el asistente: lo
   * que él lea y el filtro no («contesta a lo último que te pedí») se cuela.
   */
  antes?: Array<{ rol: 'user' | 'assistant'; texto: string }>;
  /** El mismo proveedor y modelo que el asistente que pregunta. */
  proveedor: LlmProvider;
  modelo?: string;
  /** Lo que se está esperando a la vez (la llamada del asistente): mientras
      no llegue, seguir esperando al filtro no alarga nada. */
  mientras?: Promise<unknown>;
  /** Solo la voz: de quién es, y si es otra vuelta de herramientas del mismo
      mensaje (la app llama otra vez en cada una). */
  turno?: { persona: number; esVuelta: boolean };
}

export interface VeredictoDelFiltro {
  tema: Tema;
  /** Lo que gastó esta consulta (cero si ya se sabía o si falló). */
  tokens: { entrada: number; salida: number };
}

const SIN_GASTO = { entrada: 0, salida: 0 };

/** Lo que se espera al filtro, o más si el asistente tampoco ha contestado. */
export const LIMITE_DEL_FILTRO_MS = 6_000;

/** Lo que dura un turno de voz con sus vueltas, y de sobra. */
const VIGENCIA_MS = 10 * 60_000;
const PERSONAS_MAXIMO = 500;

/** Lo último que se miró de una persona. Solo huellas: lo que escribe la
    gente no se queda en memoria. */
interface Mirado {
  texto: string;
  antes: string[];
  tema: Tema;
  hasta: number;
}

/** Sin caracteres de control ni medio emoji. Cada uno ocupa seis letras en el
    JSON que lee el filtro: con unos miles, no contestaba a tiempo y lo dejaba
    pasar. */
const legible = (texto: string) =>
  texto.replace(/(?![\n\t])[\p{Cc}\p{Cs}]/gu, '');

const huella = (texto: string) =>
  createHash('sha256').update(texto).digest('base64');

/** ¿Es `cola` el final de `lista`? */
const acabaEn = (lista: string[], cola: string[]) =>
  cola.length <= lista.length &&
  cola.every((x, i) => x === lista[lista.length - cola.length + i]);

/**
 * Dice si un mensaje es de Bookmy. Se lanza a la vez que la primera llamada
 * del asistente, así que no alarga el turno.
 *
 * Nunca lanza un error. Si el filtro falla o tarda, deja pasar el mensaje:
 * la regla de las instrucciones (reglasSoloBookmy) sigue ahí, y una avería
 * del filtro no puede dejar a nadie sin reservar.
 */
@Injectable()
export class FiltroDeTemaService {
  private readonly logger = new Logger(FiltroDeTemaService.name);
  private readonly mirados = new Map<number, Mirado>();

  async mirar(p: MensajeParaElFiltro): Promise<VeredictoDelFiltro> {
    const texto = p.texto.trim();
    if (!texto) return { tema: 'bookmy', tokens: SIN_GASTO };

    const yaDicho = this.yaDicho(p);
    if (yaDicho) return { tema: yaDicho, tokens: SIN_GASTO };

    const { tema, tokens } = await this.preguntar(p, texto);
    if (tema && tema !== 'bookmy') {
      this.logger.log(`Filtro de tema (${p.canal}): ${tema}.`);
    }
    /* Si falló, también vale para todo el turno: que no se corte a medias. */
    const veredicto = tema ?? 'bookmy';
    this.apuntar(p, veredicto);
    return { tema: veredicto, tokens };
  }

  /**
   * En otra vuelta del mismo mensaje, lo que ya se dijo de él. Las apps de
   * antes recortan por delante lo que mandan: lo de ahora tiene que ser el
   * final de lo que se miró, o traería algo que el filtro no ha visto.
   */
  private yaDicho({ turno, texto, antes }: MensajeParaElFiltro): Tema | null {
    const m = turno?.esVuelta ? this.mirados.get(turno.persona) : undefined;
    return m &&
      m.hasta > Date.now() &&
      m.texto === huella(texto) &&
      acabaEn(
        m.antes,
        (antes ?? []).map((x) => huella(x.texto)),
      )
      ? m.tema
      : null;
  }

  private apuntar(p: MensajeParaElFiltro, tema: Tema): void {
    if (!p.turno) return;
    const { persona } = p.turno;
    this.mirados.delete(persona); // al final de la lista: es la más reciente
    if (this.mirados.size >= PERSONAS_MAXIMO) {
      const primera = this.mirados.keys().next().value;
      if (primera !== undefined) this.mirados.delete(primera);
    }
    this.mirados.set(persona, {
      texto: huella(p.texto),
      antes: (p.antes ?? []).map((x) => huella(x.texto)),
      tema,
      hasta: Date.now() + VIGENCIA_MS,
    });
  }

  private async preguntar(
    p: MensajeParaElFiltro,
    mensaje: string,
  ): Promise<{ tema: Tema | null; tokens: VeredictoDelFiltro['tokens'] }> {
    const datos = JSON.stringify({
      conversacion: (p.antes ?? []).map((m) => ({
        quien: m.rol === 'user' ? 'persona' : 'asistente',
        dice: legible(m.texto),
      })),
      mensaje: legible(mensaje),
    });
    let reloj: NodeJS.Timeout | undefined;
    try {
      const respuesta = await Promise.race([
        p.proveedor.chat(
          [
            { role: 'system', content: instruccionesDelFiltro(p.canal) },
            { role: 'user', content: datos },
          ],
          [HERRAMIENTA_DEL_FILTRO],
          true,
          {
            modelo: p.modelo,
            maxTokens: 60,
            cachearPrompt: true,
            herramientaObligatoria: HERRAMIENTA_DEL_FILTRO.name,
          },
        ),
        new Promise<never>((_, fallar) => {
          const rendirse = () =>
            fallar(new Error(`más de ${LIMITE_DEL_FILTRO_MS} ms`));
          reloj = setTimeout(
            () => void Promise.resolve(p.mientras).then(rendirse, rendirse),
            LIMITE_DEL_FILTRO_MS,
          );
        }),
      ]);
      const tema = leerTema(respuesta.toolCalls?.[0]?.function.arguments);
      if (!tema) {
        this.logger.warn('Filtro de tema: respuesta que no se entiende.');
      }
      return { tema, tokens: respuesta.usage ?? SIN_GASTO };
    } catch (e) {
      this.logger.warn(
        `Filtro de tema: no contestó (${e instanceof Error ? e.message : String(e)}). El mensaje pasa.`,
      );
      return { tema: null, tokens: SIN_GASTO };
    } finally {
      clearTimeout(reloj);
    }
  }
}

/** Lo que se espera a una respuesta que ya no se va a usar. */
export const ESPERA_DEL_GASTO_MS = 1_500;

/**
 * La primera respuesta del asistente cuando el filtro ya ha dicho que no:
 * no se usa, pero se gastó y hay que apuntarla. Si no llega enseguida, null:
 * la persona no espera por un apunte.
 */
export async function siLlegaEnseguida<T>(
  llamada: Promise<T>,
): Promise<T | null> {
  let reloj: NodeJS.Timeout | undefined;
  const plazo = new Promise<null>((cumplir) => {
    reloj = setTimeout(() => cumplir(null), ESPERA_DEL_GASTO_MS);
  });
  try {
    return await Promise.race([llamada.catch(() => null), plazo]);
  } finally {
    clearTimeout(reloj);
  }
}
