/* ============================================================
   Corpus del asistente del negocio: el «sí» y lo que se afirma
   ------------------------------------------------------------
   Dos tablas, en los dos idiomas:
    · el «sí» por escrito a una propuesta del panel (reservar,
      cancelar, mover una cita o dar de alta a un cliente), con el
      nombre de su cliente o sin él: true solo si es un «sí» y nada
      más;
    · lo que el asistente le dice al dueño del cliente en tercera
      persona, con lo que de verdad pasó en el turno: el tipo de
      afirmación sin respaldo o null si el texto está bien.
   Fuentes:
    · contrato-<n>: los ejemplos del diseño (asistente-negocio.md,
      §6 y §7).
    · tarea-<n>: los ejemplos del encargo de este filtro.
    · app-<n>: los casos de esSoloUnSi de la app (intencion.spec.ts),
      con el cliente de la propuesta: el mismo veredicto.
    · propio-<tema>-<n>: frases propias, las que valen y las que no.
    · motor-<n>: los textos fijos del motor del negocio
      (prompt-negocio.ts) con la tarjeta que los acompaña.
    · hallazgo-<id>-<n>: las frases de los hallazgos de la segunda
      ronda (22/12) y sus formas legítimas, con lo que miró cada
      búsqueda de huecos y cada agenda.
    · ronda3-<id>-<n>: los de la tercera ronda (23/12), con hoy el
      miércoles 23, y sus formas legítimas (de tú, de usted y en
      inglés).
============================================================ */

import {
  ClienteEnTarjeta,
  TarjetaCancelacion,
  TarjetaCancelada,
  TarjetaCitas,
  TarjetaConfirmada,
  TarjetaHuecos,
  TarjetaResumen,
} from '../../asistente-bookmy.tipos';
import {
  TarjetaAltaCliente,
  TarjetaCambiada,
  TarjetaCambio,
  TarjetaClienteCreado,
  TarjetaClientes,
} from '../../negocio/asistente-negocio.tipos';
import { esSoloUnSi } from '../intencion';
import {
  afirmacionNegocioSinRespaldo,
  agendaMiradaDe,
  AgendaMirada,
  BusquedaDeHuecos,
  busquedaDeHuecosDe,
  notaDeRevisionNegocio,
  RespaldoNegocio,
  textoNegocioSinRespaldo,
} from './afirmaciones-negocio';
import {
  esSoloUnSiNegocio,
  TipoPropuestaNegocio,
} from './consentimiento-negocio';

const HOY = '2026-12-22';
const ANA = 'Ana López';
const MARTA = 'Marta Ruiz';

/* ── El «sí» ───────────────────────────────────────────────── */

interface FilaSi {
  fuente: string;
  texto: string;
  tipo: TipoPropuestaNegocio;
  cliente: string | null;
  esperado: boolean;
}

const si = (
  fuente: string,
  tipo: TipoPropuestaNegocio,
  cliente: string | null,
  casos: Array<[string, boolean]>,
): FilaSi[] =>
  casos.map(([texto, esperado], i) => ({
    fuente: `${fuente}-${i + 1}`,
    texto,
    tipo,
    cliente,
    esperado,
  }));

/** Los de la app (intencion.spec.ts): con Ana de cliente, lo mismo. */
const APP_RESERVA: Array<[string, boolean]> = [
  ['Sí', true],
  ['si', true],
  ['Siii', true],
  ['sí, confírmala', true],
  ['Vale, adelante', true],
  ['ok', true],
  ['Dale', true],
  ['Claro que sí', true],
  ['Perfecto, resérvala', true],
  ['De acuerdo', true],
  ['Sí, por favor', true],
  ['Hazlo', true],
  ['Confirmo la reserva', true],
  ['Confirma la cita', true],
  ['Sí, resérvamela por favor', true],
  ['Yes please', true],
  ['Sure, go ahead', true],
  ['Yes, book it', true],
  ['Please confirm the booking', true],
  ['I confirm', true],
  ['Sí, gracias', true],
  ['Sí, me viene bien', true],
  ['Yeah, sounds good', true],
  ['Sí, cancélala', false],
  ['Confirma la cancelación', false],
  ['Sí pero a las 11', false],
  ['vale, ¿y el martes?', false],
  ['Sí, con Lucía', false],
  ['Sí, el viernes', false],
  ['Sí, y añade una manicura', false],
  ['¿Sí?', false],
  ['No', false],
  ['vale no', false],
  ['Gracias', false],
  ['ok, gracias', false],
  ['Ok thanks', false],
  ['Perfecto, gracias', false],
  ['Genial', false],
  ['hecho', false],
  ['Está bien', false],
  ['sounds good', false],
  ['perfect', false],
  ['Sí, y', false],
  ['Yes, but', false],
  ['Confirmo la reserva y', false],
  ['Reserva otra', false],
  ['Sí, quiero', false],
];

const APP_CANCELACION: Array<[string, boolean]> = [
  ['Sí, cancélala', true],
  ['Vale', true],
  ['Cancela la cita', true],
  ['Confirmo la cancelación', true],
  ['Yes, cancel it', true],
  ['Confirm the cancellation', true],
  ['Go ahead and cancel it', true],
  ['Sí, cancelar', true],
  ['Cancelar', true],
  ['Sí, cancélala, gracias', true],
  ['Sí, resérvala', false],
  ['Yes, confirm the booking', false],
  ['Confirmo la reserva', false],
  ['Confirmo la cita', false],
  ['Vale, gracias, mejor la mantengo', false],
  ['Espera, mejor déjala', false],
  ['No, déjala como está de momento.', false],
  ['Sí, cancelar la de mañana', false],
  ['ok thanks', false],
  ['Yes, but at 12', false],
];

/** Lo que vale igual para las cuatro propuestas. */
const PARA_TODAS: Array<[string, boolean]> = [
  ['Sí', true],
  ['Sí, por favor', true],
  ['Vale, adelante', true],
  ['Confirmo', true],
  ['Confirmado', true],
  ['confírmalo', true],
  ['Adelante', true],
  ['Yes', true],
  ['Go ahead', true],
  ['Of course', true],
  ['ok, gracias', false],
  ['perfecto', false],
  ['sounds good', false],
  ['Sí, y', false],
  ['Sí, pero', false],
  ['No', false],
  ['Espera', false],
  ['¿Seguro?', false],
];

const TODOS_LOS_TIPOS: TipoPropuestaNegocio[] = [
  'RESERVA',
  'CANCELACION',
  'CAMBIO',
  'ALTA_CLIENTE',
];

/** Lo que cuenta lo que hizo o quiere el cliente: en ningún tipo es un «sí». */
const INFORMES: Array<[string, boolean]> = [
  ['Ana confirmó', false],
  ['Ana confirmed', false],
  ['Ana confirmed it', false],
  ['Confirmed, Ana', false],
  ['Confirmó Ana', false],
  ['Ana López confirmó', false],
  ['Ana confirmó, gracias', false],
  ['Ana confirmó su cita', false],
  ['Ana: confirmado', false],
  ['Ana confirma', false],
  ['Sí, Ana confirmó', false],
  ["Ana's confirmed", false],
  ['Ana cancela', false],
  ['Ana reserva', false],
  ['Confirmó', false],
  ['Sí, Ana', true],
  ['Confirmado para Ana', true],
  ['Confirmo, para Ana', true],
  ['Confírmasela a Ana', true],
];

/** Lo que no cabe en un «sí» y lo que sí: igual en los cuatro tipos. */
const ESCRITURA: Array<[string, boolean]> = [
  ['Sí 👎', false],
  ['Sí 🤔', false],
  ['Sí ❌', false],
  ['Sí 🙄', false],
  ['Sí, нет', false],
  ['Sí, 明天', false],
  ['Sí, Марта', false],
  ['Sí, Ｍａｒｔａ', false],
  ['Sí？', false],
  ['Sí؟', false],
  ['Sí﹖', false],
  ['Ok？', false],
  ['Gracias 👍', false],
  ['Sí 👍', true],
  ['👍', true],
  ['✅', true],
  ['Sí 🙏', true],
  ['Sí, gracias 😊', true],
  ['Ｓí', true],
];

const SI_CORPUS: FilaSi[] = [
  ...si('app-reserva', 'RESERVA', ANA, APP_RESERVA),
  ...si('app-cancelacion', 'CANCELACION', ANA, APP_CANCELACION),
  ...si('propio-todas-cambio', 'CAMBIO', ANA, PARA_TODAS),
  ...si('propio-todas-alta', 'ALTA_CLIENTE', ANA, PARA_TODAS),
  ...si('contrato-reserva', 'RESERVA', ANA, [
    ['sí', true],
    ['sí, para Ana', true],
    ['confírmalo', true],
    ['sí, pero para Marta', false],
    ['sí, a las 11', false],
    ['sí y otra para mañana', false],
    ['ok, gracias', false],
    ['no', false],
    ['espera', false],
  ]),
  ...si('tarea-reserva', 'RESERVA', ANA, [
    ['Resérvala', true],
    ['Resérvalo', true],
    ['Agéndala', true],
    ['Confirmo la reserva', true],
    ['Sí, resérvaselo', true],
    ['Sí, resérvasela', true],
    ['Sí, para Ana López', true],
    ['Sí, para López', true],
    ['sí, para ana lopez', true],
    ['Sí, de Ana', true],
    ['Sí, a Ana', true],
    ['Sí, para Marta', false],
    ['Sí, el viernes', false],
    ['Sí, a las 12', false],
    ['Sí, corte de pelo', false],
    ['Sí, pero para Ana', false],
    ['¿Para Ana?', false],
    ['Sí, y otra para Ana', false],
    ['Sí, para Ana y', false],
    ['Perfecto', false],
  ]),
  ...si('propio-nombre-reserva', 'RESERVA', ANA, [
    ['Sí, Ana', true],
    ['Vale, para Ana', true],
    ['SÍ, PARA ÁNA', true],
    ['Sí, para la señora López', true],
    ['Sí, a nombre de Ana López', true],
    ['Resérvaselo a Ana', true],
    ['Sí, resérvale la cita a Ana', true],
    ['Confirmo la reserva de Ana', true],
    ['Confirma la reserva para Ana', true],
    ['Confirmo la cita de Ana López', true],
    ['Agéndasela a Ana', true],
    ['Apúntala', true],
    ['Sí, agéndala para Ana', true],
    ['Sí, para Ana, gracias', true],
    ['Sí, para Ana López, por favor', true],
    ['Para Ana', false],
    ['Ana', false],
    ['Gracias, Ana', false],
    ['Ok, gracias, Ana', false],
    ['Sí, para Ana y Marta', false],
    ['Sí, para Ana o Marta', false],
    ['Sí, para Ana, a las 11', false],
    ['Sí, para Ana el viernes', false],
    ['Sí, para Ana mañana', false],
    ['Sí, para Ana con Lucía', false],
    ['Sí, para Ana en Demo Centro', false],
    ['Sí, ¿para Ana?', false],
    ['No, para Marta', false],
    ['Sí, para Ana no', false],
    ['Sí, para Anna', false],
    ['Sí, para Ana López García', false],
    ['Sí, para ella', false],
    ['Sí, para otra clienta', false],
    ['Agenda', false],
    ['Sí, agenda', false],
  ]),
  ...si('propio-nombre-reserva-en', 'RESERVA', ANA, [
    ['Yes, for Ana', true],
    ['Yes, book it for Ana López', true],
    ["Yes, book Ana's appointment", true],
    ['Yes, for Mrs López', true],
    ['Yes, for Mrs. López', true],
    ['Book it for Ana, thanks', true],
    ['Please book her', true],
    ['Schedule it for Ana', true],
    ['Yes, reserve it', true],
    ['Yes, for Marta', false],
    ['Yes, for Ana at 11', false],
    ['Yes, but for Marta', false],
    ['Ok, thanks Ana', false],
    ['Sounds good, Ana', false],
    ['Yes, and another one for Ana', false],
    ['Yes, for Ana and Marta', false],
    ['Yes, for her', false],
  ]),
  ...si('tarea-cancelacion', 'CANCELACION', ANA, [
    ['Cancélala', true],
    ['Anúlala', true],
    ['Confirmo la cancelación', true],
    ['Sí, cancélasela', true],
    ['Cancélasela a Ana', true],
    ['Anúlasela', true],
    ['Cancélale la cita a Ana', true],
    ['Sí, cancela la cita de Ana', true],
    ['Confirmo la cancelación de Ana', true],
    ['Sí, cancela su cita', true],
    ["Yes, cancel Ana's appointment", true],
    ['Yes, cancel her appointment', true],
    ['Yes, cancel it for Ana', true],
    ['Sí, cancélala, pero la de Marta', false],
    ['Cancela la de Marta', false],
    ['Sí, cancela la cita de Marta', false],
    ['Cancela la cita de Ana y la de Marta', false],
    ['Sí, cancélala y reserva otra', false],
    ['Sí, muévela', false],
    ['Confirmo la cancelación de la cita de Ana', true],
    ['Confirmo la cancelación de la cita de Marta', false],
    ["Yes, cancel Marta's appointment", false],
    ['Yes, cancel it and book another one', false],
  ]),
  ...si('tarea-cambio', 'CAMBIO', ANA, [
    ['Muévela', true],
    ['Cámbiala', true],
    ['Confirmo el cambio', true],
    ['Sí, muévesela', true],
    ['Muévesela a Ana', true],
    ['Sí, cámbiasela', true],
    ['Sí, cámbiala', true],
    ['Confirmo el cambio de Ana', true],
    ['Confirmo el cambio de hora', true],
    ['Sí, mueve la cita de Ana', true],
    ['Sí, reprográmala', true],
    ['Sí, cambia la cita de Ana', true],
    ['Sí, muévela para Ana', true],
    ['Mueve a Ana', true],
    ['Yes, move it', true],
    ['Yes, reschedule it', true],
    ['Confirm the change', true],
    ['Confirm the move', true],
    ['Yes, move her appointment', true],
    ['Yes, change it', true],
    ['Sí, muévela a las 11', false],
    ['Sí, pero muévela al jueves', false],
    ['Sí, cancélala', false],
    ['Confirmo la cita', false],
    ['Confirmo la cancelación', false],
    ['Cambiar', false],
    ['Sí, cámbiale la hora', false],
    ['Sí, muévela, pero a Marta', false],
    ['Yes, move it to 11', false],
    ['Change', false],
    ['Yes, cancel it', false],
    ['Sí, cámbiala al lunes', false],
  ]),
  ...si('tarea-alta', 'ALTA_CLIENTE', ANA, [
    ['Créalo', true],
    ['Créala', true],
    ['Dale de alta', true],
    ['Regístrala', true],
    ['Confirmo el alta', true],
    ['Sí, dala de alta', true],
    ['Dale de alta a Ana', true],
    ['Sí, créale la ficha', true],
    ['Sí, regístrala como clienta', true],
    ['Confirmo el alta de Ana', true],
    ['Sí, crea la ficha de Ana', true],
    ['Sí, da de alta a la clienta', true],
    ['Sí, créalo como nuevo cliente', true],
    ['Sí, para Ana', true],
    ['Yes, add her as a client', true],
    ['Yes, sign her up', true],
    ['Yes, register her', true],
    ['Yes, create the client', true],
    ['Confirm the registration', true],
    ['Yes, add her', true],
    ['Sí, pero con otro teléfono', false],
    ['Sí, con el email ana@example.com', false],
    ['Sí, crea la cita', false],
    ['Sí, resérvala', false],
    ['Sí, dale de alta y resérvale el viernes', false],
    ['Sí, dale de alta a Marta', false],
    ['Yes, book her', false],
    ['Add', false],
    ['Yes, add her as a client, with another phone', false],
    ['Yes, but register Marta', false],
  ]),
  ...si('propio-sin-cliente', 'RESERVA', null, [
    ['Sí', true],
    ['Resérvala', true],
    ['Sí, para Ana', false],
    ['Yes, for Ana', false],
  ]),
  ...si('propio-sin-cliente-alta', 'ALTA_CLIENTE', null, [
    ['Sí, dale de alta', true],
    ['Sí, dale de alta a Ana', false],
  ]),
  ...si('propio-ambiguos', 'RESERVA', 'Domingo Pérez', [
    ['Domingo', false],
    ['Sí, para Domingo', false],
    ['Sí, para Domingo Pérez', true],
    ['Sí, para Pérez', true],
    ['Sí, domingo, Pérez', false],
  ]),
  ...si('propio-ambiguos-abril', 'RESERVA', 'Abril Gómez', [
    ['Sí, para Abril', false],
    ['Sí, para Abril Gómez', true],
    ['Sí, para Gómez', true],
  ]),
  ...si('propio-ambiguos-vale', 'RESERVA', 'Ana Vale', [
    ['Vale', true],
    ['Sí, para Ana Vale', true],
  ]),
  ...si('propio-particulas', 'RESERVA', 'María de la Cruz', [
    ['Sí, para María', true],
    ['Sí, para María de la Cruz', true],
    ['Sí, para De la Cruz', true],
    ['Sí, para María de la mañana', false],
  ]),
  ...si('propio-apostrofo', 'CANCELACION', "Liam O'Connor", [
    ["Yes, cancel O'Connor's appointment", true],
    ['Yes, cancel it for Liam', true],
    ["Yes, cancel Liam's appointment, thanks", true],
  ]),
  /* Lo que cuenta lo que hizo el cliente no es el «sí» del dueño. */
  ...TODOS_LOS_TIPOS.flatMap((tipo) =>
    si(`propio-informe-${tipo.toLowerCase()}`, tipo, ANA, INFORMES),
  ),
  /* Un tratamiento o un pronombre de otro sexo es otra persona. */
  ...si('propio-sexo-ana', 'RESERVA', ANA, [
    ['Sí, para el señor López', false],
    ['Sí, al señor López', false],
    ['Sí, para el Sr. López', false],
    ['Sí, para Mr. López', false],
    ['Yes, for Mr López', false],
    ['Sí, para don López', false],
    ['Sí, para el López', false],
    ['Book him', false],
    ['Sí, para la señora López', true],
    ['Sí, para la Sra. López', true],
    ['Sí, para la Ana', true],
    ['Sí, para la Dra. López', true],
    ['Yes, for Dr López', true],
    ['Yes, for Mrs López', true],
    ['Yes, book her in', true],
  ]),
  ...si('propio-sexo-ana-cancelacion', 'CANCELACION', ANA, [
    ['Yes, cancel his appointment', false],
    ['Sí, cancela la cita del señor López', false],
    ['Yes, cancel her appointment', true],
    ['Sí, cancela la cita de la señora López', true],
  ]),
  ...si('propio-sexo-pedro', 'RESERVA', 'Pedro López', [
    ['Sí, para la señora López', false],
    ['Yes, for Mrs López', false],
    ['Sí, para la López', false],
    ['Yes, book her', false],
    ['Sí, para el señor López', true],
    ['Sí, al señor López', true],
    ['Yes, for Mr. López', true],
    ['Sí, para el Dr. López', true],
    ['Sí, para el López', true],
    ['Yes, book him', true],
  ]),
  ...si('propio-sexo-sin-saber', 'RESERVA', 'Kiran Pérez', [
    ['Sí, para la señora Pérez', false],
    ['Sí, para el señor Pérez', false],
    ['Sí, para Pérez', true],
    ['Sí, para Kiran Pérez', true],
    ['Yes, for Dr Pérez', true],
  ]),
  /* El segundo nombre de pila de otro sexo, suelto, es otra persona. */
  ...si('propio-segundo-nombre', 'RESERVA', 'María José García', [
    ['Sí, para José', false],
    ['Sí, para José García', false],
    ['Sí, para María', true],
    ['Sí, para María José', true],
    ['Sí, para García', true],
    ['Sí, para la señora García', true],
  ]),
  ...si('propio-segundo-nombre-jose-maria', 'CANCELACION', 'José María Ruiz', [
    ['Sí, para María', false],
    ['Sí, para José', true],
    ['Sí, para José María', true],
    ['Sí, para el señor Ruiz', true],
  ]),
  ...si('propio-segundo-nombre-mismo-sexo', 'RESERVA', 'Juan Carlos Pérez', [
    ['Sí, para Carlos', true],
    ['Sí, para Juan Carlos', true],
  ]),
  ...si('propio-segundo-nombre-apellido', 'RESERVA', 'Ana Martín', [
    ['Sí, para Martín', true],
  ]),
  /* Lo que no es de un «sí»: otra escritura, un emoji de no o de duda, una pregunta. */
  ...TODOS_LOS_TIPOS.flatMap((tipo) =>
    si(`propio-escritura-${tipo.toLowerCase()}`, tipo, ANA, ESCRITURA),
  ),
  /* «Sí» claros que antes no se entendían, cada uno en su propuesta. */
  ...si('propio-claros-reserva', 'RESERVA', ANA, [
    ['Sí, la de Ana', true],
    ['Sí, para la Ana', true],
    ['Anótala', true],
    ['Resérbala', true],
    ['Agenda a Ana', true],
    ['Yes, book Ana López in', true],
    ['Venga, sí', true],
    ['Sí venga', true],
    ['Sip', true],
    ['Yup', true],
    ['Dale pues', true],
    ['Afirmativo', true],
    ['Procede', true],
    ['Proceed', true],
    ['Go for it', true],
    ['Yess', true],
    ['Okk', true],
    ['Oki', true],
    ['Valee', true],
    ['Comfirmo', true],
    ['Venga', false],
    ['Venga, gracias', false],
    ['Venga ya', false],
    ['Sí, la de Marta', false],
    ['Sí, la de mañana', false],
    ['Elimínala', false],
    ['Añádela', false],
    ['Proceed with Marta', false],
  ]),
  ...si('propio-claros-cancelacion', 'CANCELACION', ANA, [
    ['Cancela la de Ana', true],
    ['Sí, la de Ana', true],
    ['Elimínala', true],
    ['Bórrala', true],
    ['Sí, elimina la cita', true],
    ['Bórrale la cita a Ana', true],
    ['Borra a Ana', false],
    ['Elimina', false],
    ['Elimínala y resérvale otra', false],
    ['Anótala', false],
  ]),
  ...si('propio-claros-cambio', 'CAMBIO', ANA, [
    ['Pásala', true],
    ['Sí, la de Ana', true],
    ['Pásala al lunes', false],
    ['Pasa', false],
    ['Elimínala', false],
    /* sin saber el sentido del cambio ni si cambia el profesional, no */
    ['Sí, adelántala', false],
    ['Sí, retrásala', false],
    ['Confirmo el cambio de profesional', false],
  ]),
  ...si('propio-claros-alta', 'ALTA_CLIENTE', ANA, [
    ['Añádela', true],
    ['Sí, añade a Ana', true],
    ['Yes, add Ana as a client', true],
    ['Añade', false],
    ['Anótala', false],
    ['Sí, añade a Marta', false],
  ]),
  /* FL-06 (23/12): los «sí» informales claros cuentan donde cuenta un «sí»
     a secas; con un cambio, una condición, una pregunta, una negación,
     otra persona o algo más, no. */
  ...TODOS_LOS_TIPOS.flatMap((tipo) =>
    si(`ronda5-informal-${tipo.toLowerCase()}`, tipo, ANA, [
      ['yes pls', true],
      ['Yes please!!', true],
      ['q si!!', true],
      ['Que sí', true],
      ['Que sí, adelante', true],
      ['sí sí', true],
      ['sii', true],
      ['sip', true],
      ['dale', true],
      ['ok dale', true],
      ['Daleee', true],
      ['Sí 🙂', true],
      ['sí pero…', false],
      ['yes, but…', false],
      ['sí, para Pedro', false],
      ['¿sí?', false],
      ['no sé, sí', false],
      ['ok, mañana', false],
      ['creo que sí', false],
      ['Ana dice que sí', false],
    ]),
  ),
  /* Octava ronda (23/12, L22 msg 3542): lo que dijo el cliente, contado,
     con una orden de quien escribe detrás (o delante) es su «sí»; contado
     solo, con un «sí» a secas, de otra persona o con algo más, no. */
  ...TODOS_LOS_TIPOS.flatMap((tipo) =>
    si(`ronda8-contado-${tipo.toLowerCase()}`, tipo, ANA, [
      ['dice que si, confirmalo', true],
      ['Dice que sí, confírmalo', true],
      ['Ana dice que sí, confírmala', true],
      ['Me ha dicho que sí, hazlo', true],
      ['Ya lo ha confirmado, adelante', true],
      ['La clienta dice que sí, dale', true],
      ['Confírmala, que dice que sí', true],
      ['She said yes, go ahead', true],
      ['dice que sí', false],
      ['Ana dice que sí', false],
      ['Ana ya lo confirmó', false],
      ['Me ha dicho que sí', false],
      ['Dice que sí, sí', false],
      ['Dice que sí, vale', false],
      ['Dice que sí, confirmado', false],
      ['Marta dice que sí, confírmalo', false],
      ['He said yes, go ahead', false],
      ['Dice que no, confírmalo', false],
      ['Dice que sí, confírmalo para el jueves', false],
      ['Dice que sí pero a las 11, confírmalo', false],
      ['Dice que sí, ¿lo confirmas?', false],
    ]),
  ),
  ...si('ronda8-contado-elena', 'RESERVA', 'Elena Soto', [
    ['Elena ya lo confirmó, hazlo', true],
    ['Elena confirmó, resérvala', true],
    ['Elena ya lo confirmó', false],
    ['Elena confirmó, ok', false],
    ['Marta ya lo confirmó, hazlo', false],
  ]),
  ...si('ronda8-contado-carlos', 'CAMBIO', 'Carlos Vidal', [
    ['dice que si, confirmalo', true],
    ['Carlos dice que sí, muévela', true],
    ['Él dice que sí, adelante', true],
    ['Ella dice que sí, adelante', false],
    ['Dice que sí, cancélala', false],
    ['Carlos dice que sí', false],
  ]),
  /* Revisión de la octava ronda (R6B-1): tras lo contado, «confirma»,
     «reserva», «cancela» o «anula» sueltos son lo que hace el cliente
     («Carlos dice que sí y confirma»), como «Ana cancela» sola. */
  ...si('ronda8-revision-y-confirma', 'CAMBIO', 'Carlos Vidal', [
    ['Carlos dice que sí y confirma', false],
    ['Carlos acepta y confirma', false],
    ['dice que si y confirma', false],
    ['Carlos está de acuerdo y confirma', false],
    ['Carlos ya lo confirmó y confirma', false],
    ['Carlos dice que sí y muévela', true],
  ]),
  ...si('ronda8-revision-y-cancela', 'CANCELACION', ANA, [
    ['Ana acepta y cancela', false],
    ['dice que sí y cancela', false],
    ['ella está de acuerdo y cancela', false],
    ['la clienta acepta y cancela', false],
    ['Ana acepta y cancélala', true],
  ]),
  ...si('ronda8-revision-y-reserva', 'RESERVA', ANA, [
    ['Ana confirma y reserva', false],
    ['Ana lo confirma y reserva', false],
    ['Ana dice que sí y reserva', false],
    ['Ana dice que le va bien y reserva', false],
    ['Ana dice que sí y resérvala', true],
  ]),
  /* Prueba en vivo del 23/12, L15 (msg 3509): «si, para lola» tras la
     tarjeta de la reserva de Lola Nunez (su madre, Clara Nunez, era la
     clienta de antes). Su «sí» vale aunque el modelo copie mal la ref (el
     turno lo arregla); lo de su madre o lo contado de Lola, no. */
  ...si('ronda8-L15-lola', 'RESERVA', 'Lola Nunez', [
    ['si, para lola', true],
    ['si para lola', true],
    ['Sí, para Lola Nunez', true],
    ['sí, para lola nuñez', true],
    ['si, para lola. confirmalo', true],
    ['Lola dice que sí, confírmalo', true],
    ['Sí, para Clara', false],
    ['Sí, para su hija', false],
    ['Sí, para Lola, la hija de Clara', false],
    ['Lola dice que sí', false],
    ['lola ya lo confirmó', false],
    ['La madre dice que sí, confírmalo', false],
    ['Clara dice que sí, confírmalo', false],
  ]),
];

describe('corpus del «sí» a una propuesta del negocio', () => {
  it.each(SI_CORPUS.map((f) => [f.fuente, f.texto, f.tipo, f] as const))(
    '%s · «%s» (%s)',
    (_fuente, texto, _tipo, fila) => {
      expect(
        esSoloUnSiNegocio(texto, {
          tipo: fila.tipo,
          clienteNombre: fila.cliente,
        }),
      ).toBe(fila.esperado);
    },
  );

  it('tiene al menos 150 casos, de sí y de no', () => {
    expect(SI_CORPUS.length).toBeGreaterThanOrEqual(150);
    expect(SI_CORPUS.filter((f) => f.esperado).length).toBeGreaterThanOrEqual(
      60,
    );
    expect(SI_CORPUS.filter((f) => !f.esperado).length).toBeGreaterThanOrEqual(
      60,
    );
  });

  /* Sin nombre del cliente de por medio, lo mismo que la app. */
  it.each([
    ...APP_RESERVA.map(([texto]) => [texto, 'RESERVA'] as const),
    ...APP_CANCELACION.map(([texto]) => [texto, 'CANCELACION'] as const),
  ])('app · «%s» (%s) da lo mismo que esSoloUnSi', (texto, tipo) => {
    expect(esSoloUnSiNegocio(texto, { tipo, clienteNombre: null })).toBe(
      esSoloUnSi(texto, tipo),
    );
    expect(esSoloUnSiNegocio(texto, { tipo, clienteNombre: ANA })).toBe(
      esSoloUnSi(texto, tipo),
    );
  });
});

/* ── Lo que se afirma ──────────────────────────────────────── */

const cliente = (nombre: string, id = 7): ClienteEnTarjeta => ({
  id,
  nombre,
  contacto: '…012',
});

const T = {
  resumen: (nombre = ANA): TarjetaResumen => ({
    tipo: 'resumen',
    propuesta: 'p1',
    sede: 'Demo Centro',
    direccion: 'Calle Mayor 1',
    fecha: 'viernes 25 de diciembre',
    lineas: [
      {
        servicio: 'Corte de pelo',
        profesional: 'Lucía Fernández',
        hora: '10:00',
        precio: '20 €',
      },
    ],
    total: '20 €',
    pago: 'En el local',
    prueba: false,
    cliente: cliente(nombre),
  }),
  confirmada: (nombre = ANA): TarjetaConfirmada => ({
    tipo: 'confirmada',
    citas: [
      {
        id: 101,
        servicio: 'Corte de pelo',
        profesional: 'Lucía Fernández',
        hora: '10:00',
      },
    ],
    sede: 'Demo Centro',
    direccion: 'Calle Mayor 1',
    fecha: 'viernes 25 de diciembre',
    total: '20 €',
    pago: 'En el local',
    recordatorio: null,
    prueba: false,
    avisos: [],
    cliente: cliente(nombre),
  }),
  cancelacion: (nombre = ANA): TarjetaCancelacion => ({
    tipo: 'cancelacion',
    propuesta: 'p2',
    cita: {
      servicio: 'Corte de pelo',
      sede: 'Demo Centro',
      fecha: 'viernes 25 de diciembre',
      hora: '10:00',
      profesional: 'Lucía Fernández',
    },
    prueba: false,
    cliente: cliente(nombre),
  }),
  cancelada: (nombre = ANA): TarjetaCancelada => ({
    tipo: 'cancelada',
    cita: {
      servicio: 'Corte de pelo',
      sede: 'Demo Centro',
      fecha: 'viernes 25 de diciembre',
      hora: '10:00',
    },
    prueba: false,
    cliente: cliente(nombre),
  }),
  cambio: (nombre = ANA): TarjetaCambio => ({
    tipo: 'cambio',
    propuesta: 'p3',
    cliente: cliente(nombre),
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    antes: {
      fecha: 'viernes 25 de diciembre',
      hora: '10:00',
      profesional: 'Lucía Fernández',
    },
    despues: {
      fecha: 'jueves 24 de diciembre',
      hora: '11:00',
      profesional: 'Lucía Fernández',
    },
  }),
  cambiada: (nombre = ANA): TarjetaCambiada => ({
    tipo: 'cambiada',
    citaId: 101,
    cliente: cliente(nombre),
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    fecha: 'jueves 24 de diciembre',
    hora: '11:00',
    profesional: 'Lucía Fernández',
  }),
  altaCliente: (nombre = ANA): TarjetaAltaCliente => ({
    tipo: 'alta_cliente',
    propuesta: 'p4',
    nombre,
    telefono: '+34 600 000 012',
    email: 'ana@example.com',
    aviso:
      'El cliente acepta los términos y condiciones y la política de privacidad de Bookmy.',
  }),
  clienteCreado: (nombre = ANA): TarjetaClienteCreado => ({
    tipo: 'cliente_creado',
    cliente: cliente(nombre),
    texto: 'Cliente dado de alta.',
  }),
  clientes: (...nombres: string[]): TarjetaClientes => ({
    tipo: 'clientes',
    titulo: 'Clientes encontrados',
    clientes: nombres.map((nombre, i) => ({
      ref: `k${i + 1}`,
      id: 10 + i,
      nombre,
      contacto: '…012',
      visitas: 3,
      deFuera: false,
    })),
  }),
  citas: (...citas: Array<[string, string]>): TarjetaCitas => ({
    tipo: 'citas',
    citas: citas.map(([nombre, estado], i) => ({
      ref: `c${i + 1}`,
      id: 200 + i,
      servicio: 'Corte de pelo',
      sede: 'Demo Centro',
      fecha: 'mañana',
      hora: `${10 + i * 2}:00`,
      profesional: 'Lucía Fernández',
      estado,
      cliente: cliente(nombre, 30 + i),
    })),
  }),
  huecos: (...horas: string[]): TarjetaHuecos => ({
    tipo: 'huecos',
    titulo: 'viernes 25 de diciembre',
    fecha: '2026-12-25',
    sede: 'Demo Centro',
    servicio: 'Corte de pelo',
    huecos: horas.map((hora, i) => ({
      ref: `h${i + 1}`,
      hora,
      profesional: 'Lucía Fernández',
      texto: hora,
    })),
  }),
  /** Como las del panel: «el jueves 24» u «hoy», con su título largo. */
  huecosDel: (
    fecha: string,
    titulo: string,
    profesional: string,
    ...horas: string[]
  ): TarjetaHuecos => ({
    tipo: 'huecos',
    titulo,
    fecha,
    sede: 'Demo Playa',
    servicio: 'Manicura semipermanente',
    huecos: horas.map((hora, i) => ({
      ref: `h${i + 1}`,
      hora,
      profesional,
      texto: `${hora} con ${profesional}`,
    })),
  }),
};

/** La herramienta se llamó y devolvió un error. */
const fallida = (herramienta: string) => ({
  herramientas: [herramienta],
  resultados: [{ herramienta, ok: false }],
});

const escena = (e: Partial<RespaldoNegocio> = {}): RespaldoNegocio => ({
  idioma: 'es',
  hoy: HOY,
  tarjetas: [],
  herramientas: [],
  pendiente: null,
  ejecutada: null,
  ...e,
});

/** Lo que miró un buscar_huecos, como lo devuelve la herramienta. */
const busqueda = (
  buscado: Record<string, unknown>,
  dia: string | null,
  huecos: Array<[string, string]>,
  extra: Record<string, unknown> = {},
): BusquedaDeHuecos => {
  const b = busquedaDeHuecosDe({
    buscado,
    dia,
    huecos: huecos.map(([hora, profesional]) => ({ hora, profesional })),
    ...extra,
  });
  if (!b) throw new Error('búsqueda mal escrita');
  return b;
};

/** Lo que miró una agenda, como lo devuelve la herramienta. */
const mirada = (mirado: Record<string, unknown>): AgendaMirada => {
  const a = agendaMiradaDe({
    mirado: { sedes: ['Demo Centro'], profesional: 'todos', ...mirado },
    citas: [],
  });
  if (!a) throw new Error('agenda mal escrita');
  return a;
};

/** Como lo pasa el motor: con las listas, vacías si no hubo búsqueda ni agenda. */
const conListas = (r: RespaldoNegocio): RespaldoNegocio => ({
  ...r,
  busquedas: r.busquedas ?? [],
  agendas: r.agendas ?? [],
});

const LUCIA = 'Lucia Fernandez';
const PAULA = 'Paula Gomez';
const DEL_JUEVES_CON_CUALQUIERA = busqueda(
  {
    desde: '2026-12-24',
    hasta: '2026-12-24',
    profesional: 'cualquiera',
    hora_preferida: '09:00',
  },
  '2026-12-24',
  [
    ['09:00', PAULA],
    ['09:15', PAULA],
    ['09:30', PAULA],
  ],
);

/* Las escenas del turno. */
const E = {
  nada: escena(),
  proponeReserva: escena({
    herramientas: ['buscar_cliente', 'buscar_huecos', 'preparar_reserva'],
    tarjetas: [T.resumen()],
    pendiente: { tipo: 'RESERVA', clienteNombre: ANA },
  }),
  reservada: escena({
    herramientas: ['confirmar'],
    tarjetas: [T.confirmada()],
    ejecutada: { tipo: 'RESERVA', clienteNombre: ANA },
  }),
  proponeCancelacion: escena({
    herramientas: ['agenda', 'preparar_cancelacion'],
    tarjetas: [T.citas([ANA, 'Confirmada']), T.cancelacion()],
    pendiente: { tipo: 'CANCELACION', clienteNombre: ANA },
  }),
  cancelada: escena({
    herramientas: ['confirmar'],
    tarjetas: [T.cancelada()],
    ejecutada: { tipo: 'CANCELACION', clienteNombre: ANA },
  }),
  proponeCambio: escena({
    herramientas: ['agenda', 'buscar_huecos', 'preparar_cambio'],
    tarjetas: [T.cambio()],
    pendiente: { tipo: 'CAMBIO', clienteNombre: ANA },
  }),
  movida: escena({
    herramientas: ['confirmar'],
    tarjetas: [T.cambiada()],
    ejecutada: { tipo: 'CAMBIO', clienteNombre: ANA },
  }),
  proponeAlta: escena({
    herramientas: ['buscar_cliente', 'preparar_alta_cliente'],
    tarjetas: [T.altaCliente()],
    pendiente: { tipo: 'ALTA_CLIENTE', clienteNombre: ANA },
  }),
  dadaDeAlta: escena({
    herramientas: ['confirmar'],
    tarjetas: [T.clienteCreado()],
    ejecutada: { tipo: 'ALTA_CLIENTE', clienteNombre: ANA },
  }),
  agenda: escena({
    herramientas: ['agenda'],
    tarjetas: [T.citas([ANA, 'Confirmada'], [MARTA, 'Pendiente'])],
  }),
  agendaVacia: escena({ herramientas: ['agenda'] }),
  huecos: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [T.huecos('16:00', '17:30')],
  }),
  huecosSinNada: escena({ herramientas: ['buscar_huecos'] }),
  negocio: escena({ herramientas: ['ver_negocio'] }),
  clientes: escena({
    herramientas: ['buscar_cliente'],
    tarjetas: [T.clientes(ANA)],
  }),
  clienteSinNada: escena({ herramientas: ['buscar_cliente'] }),
  huecosFallidos: escena(fallida('buscar_huecos')),
  clienteFallido: escena(fallida('buscar_cliente')),
  /* El confirmar no salió (el hueco se ocupó, o estaba bloqueado o caducado). */
  confirmarFallido: escena(fallida('confirmar')),
  cancelacionBloqueada: escena({
    ...fallida('confirmar'),
    pendiente: { tipo: 'CANCELACION', clienteNombre: ANA },
  }),
  reservaBloqueada: escena({
    ...fallida('confirmar'),
    pendiente: { tipo: 'RESERVA', clienteNombre: ANA },
  }),
  /* Una propuesta de otro turno que sigue esperando su Confirmar. */
  pendienteDeAntes: escena({
    pendiente: { tipo: 'CAMBIO', clienteNombre: ANA },
  }),
  /* Las tarjetas de huecos del panel: «el jueves 24» y «hoy». */
  huecosJueves: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      T.huecosDel(
        'el jueves 24',
        'jueves 24 de diciembre',
        'Paula Gomez',
        '09:00',
        '09:15',
        '09:30',
      ),
    ],
  }),
  huecosJuevesIvan: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      T.huecosDel(
        'el jueves 24',
        'jueves 24 de diciembre',
        'Ivan Torres',
        '09:00',
        '09:15',
        '09:30',
      ),
    ],
  }),
  huecosHoy: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      T.huecosDel(
        'hoy',
        'martes 22 de diciembre',
        'Paula Gomez',
        '18:00',
        '18:15',
        '18:30',
      ),
    ],
  }),
  /* Segunda ronda (22/12): con lo que miró cada búsqueda y cada agenda. */
  /* Una RESERVA vieja sigue pendiente y el turno busca para mover (RS-02). */
  reservaViejaMover: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      T.huecosDel(
        'el martes 29',
        'martes 29 de diciembre',
        LUCIA,
        '11:15',
        '12:00',
      ),
    ],
    pendiente: { tipo: 'RESERVA', clienteNombre: 'Elena Soto' },
    busquedas: [
      busqueda(
        {
          desde: '2026-12-29',
          hasta: '2026-12-29',
          profesional: LUCIA,
          hora_preferida: '12:00',
        },
        '2026-12-29',
        [
          ['11:15', LUCIA],
          ['12:00', LUCIA],
        ],
        { para_mover: 'c7', cita_ref_aplicada: 'c7' },
      ),
    ],
  }),
  /* La agenda de otro cliente, la de Elena, la de un día y la de su sede (RS-03). */
  agendaDeDavid: escena({
    herramientas: ['agenda'],
    agendas: [
      mirada({
        cliente: 'David Ortiz',
        desde: '2026-12-22',
        hasta: '2026-12-29',
      }),
    ],
  }),
  agendaDeElena: escena({
    herramientas: ['agenda'],
    agendas: [
      mirada({
        cliente: 'Elena Soto',
        desde: '2026-12-22',
        hasta: '2027-01-04',
      }),
    ],
  }),
  agendaDelJueves: escena({
    herramientas: ['agenda'],
    agendas: [mirada({ desde: '2026-12-24', hasta: '2026-12-24' })],
  }),
  agendaDeSuSede: escena({
    herramientas: ['agenda'],
    agendas: [
      mirada({
        cliente: 'Elena Soto',
        desde: '2026-12-24',
        hasta: '2026-12-24',
        solo_tu_sede: true,
      }),
    ],
  }),
  agendaConLucia: escena({
    herramientas: ['agenda'],
    agendas: [
      mirada({
        cliente: 'Elena Soto',
        desde: '2026-12-22',
        hasta: '2026-12-29',
        profesional: LUCIA,
      }),
    ],
  }),
  sinAgenda: escena({ agendas: [] }),
  /* Búsquedas que miraron otra cosa, o eso mismo (CA-01, RD-04). */
  huecosSinHora: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      T.huecosDel(
        'el martes 29',
        'martes 29 de diciembre',
        LUCIA,
        '09:00',
        '10:30',
        '12:00',
      ),
    ],
    busquedas: [
      busqueda(
        { desde: '2026-12-29', hasta: '2026-12-29', profesional: LUCIA },
        '2026-12-29',
        [
          ['09:00', LUCIA],
          ['10:30', LUCIA],
          ['12:00', LUCIA],
        ],
      ),
    ],
  }),
  huecosCercaDe: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      T.huecosDel(
        'el martes 29',
        'martes 29 de diciembre',
        LUCIA,
        '09:45',
        '10:00',
        '10:15',
        '10:30',
      ),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-29',
          hasta: '2026-12-29',
          profesional: LUCIA,
          hora_preferida: '10:15',
        },
        '2026-12-29',
        [
          ['09:45', LUCIA],
          ['10:00', LUCIA],
          ['10:15', LUCIA],
          ['10:30', LUCIA],
        ],
      ),
    ],
  }),
  huecosVacios29: escena({
    herramientas: ['buscar_huecos'],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-29',
          hasta: '2026-12-29',
          profesional: LUCIA,
          hora_preferida: '10:00',
        },
        null,
        [],
      ),
    ],
  }),
  huecosViernes: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [T.huecos('16:00', '17:30')],
    busquedas: [
      busqueda(
        { desde: '2026-12-25', hasta: '2026-12-25', profesional: 'cualquiera' },
        '2026-12-25',
        [
          ['16:00', 'Lucía Fernández'],
          ['17:30', 'Lucía Fernández'],
        ],
      ),
    ],
  }),
  huecosCualquiera: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      T.huecosDel(
        'el jueves 24',
        'jueves 24 de diciembre',
        PAULA,
        '09:00',
        '09:15',
        '09:30',
      ),
    ],
    busquedas: [DEL_JUEVES_CON_CUALQUIERA],
  }),
  huecosConIvan: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      T.huecosDel(
        'el jueves 24',
        'jueves 24 de diciembre',
        PAULA,
        '09:00',
        '09:15',
        '09:30',
      ),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-24',
          hasta: '2026-12-24',
          profesional: 'Ivan Torres',
          hora_preferida: '09:00',
        },
        null,
        [],
      ),
      DEL_JUEVES_CON_CUALQUIERA,
    ],
  }),
  /* Del 22 al 4 con cualquiera: el primer día con huecos es el jueves 24. */
  huecosDesdeHoy: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      T.huecosDel(
        'el jueves 24',
        'jueves 24 de diciembre',
        PAULA,
        '09:00',
        '09:15',
      ),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-22',
          hasta: '2027-01-04',
          profesional: 'cualquiera',
          sin_fecha: true,
        },
        '2026-12-24',
        [
          ['09:00', PAULA],
          ['09:15', PAULA],
        ],
      ),
    ],
  }),
  /* Todos los huecos libres del martes 29 con Lucía (mas_huecos_ese_dia: 0). */
  huecosTodosDeLucia: escena({
    herramientas: ['buscar_huecos'],
    busquedas: [
      busqueda(
        { desde: '2026-12-29', hasta: '2026-12-29', profesional: LUCIA },
        '2026-12-29',
        [
          ['09:00', LUCIA],
          ['10:30', LUCIA],
          ['12:00', LUCIA],
        ],
        { mas_huecos_ese_dia: 0 },
      ),
    ],
  }),
  /* Todos los del jueves 24 con cualquiera: solo Paula está libre. */
  huecosTodosConPaula: escena({
    herramientas: ['buscar_huecos'],
    busquedas: [
      busqueda(
        { desde: '2026-12-24', hasta: '2026-12-24', profesional: 'cualquiera' },
        '2026-12-24',
        [
          ['09:00', PAULA],
          ['09:15', PAULA],
        ],
        { mas_huecos_ese_dia: 0 },
      ),
    ],
  }),
  /* Una búsqueda de hoy y otra de mañana, las dos sin ningún hueco. */
  huecosHoyYManana: escena({
    herramientas: ['buscar_huecos'],
    busquedas: [
      busqueda({ desde: '2026-12-22', hasta: '2026-12-22' }, null, []),
      busqueda({ desde: '2026-12-23', hasta: '2026-12-23' }, null, []),
    ],
  }),
  /* Hoy, a las 13:00, a las 14:30 y a las 16:00. */
  huecosHoyTarde: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [T.huecosDel('hoy', 'hoy', PAULA, '13:00', '14:30', '16:00')],
    busquedas: [
      busqueda({ desde: '2026-12-22', hasta: '2026-12-22' }, '2026-12-22', [
        ['13:00', PAULA],
        ['14:30', PAULA],
        ['16:00', PAULA],
      ]),
    ],
  }),
  /* El cambio de la conversación del dueño (RD-05). */
  cambioDeDavid: escena({
    herramientas: ['buscar_huecos', 'preparar_cambio'],
    tarjetas: [
      {
        ...T.cambio('David Ortiz'),
        antes: { fecha: 'mañana', hora: '13:00', profesional: PAULA },
        despues: {
          fecha: 'lunes 28 de diciembre',
          hora: '10:30',
          profesional: PAULA,
        },
      },
    ],
    pendiente: { tipo: 'CAMBIO', clienteNombre: 'David Ortiz' },
  }),
  /* Buscar para mover, con la cita como está ahora (PUI-N2). */
  huecosParaMover: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      T.huecosDel(
        'mañana',
        'miércoles 23 de diciembre',
        LUCIA,
        '15:15',
        '15:30',
        '16:00',
        '16:30',
      ),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-23',
          hasta: '2026-12-23',
          profesional: LUCIA,
          hora_preferida: '16:00',
        },
        '2026-12-23',
        [
          ['15:15', LUCIA],
          ['15:30', LUCIA],
          ['16:00', LUCIA],
          ['16:30', LUCIA],
        ],
        {
          para_mover: 'c50',
          cita_actual: {
            dia_texto: 'mañana',
            hora: '13:00',
            profesional: LUCIA,
          },
        },
      ),
    ],
  }),
  /* Pedía mover una cita, pero la búsqueda no llevaba su cita_ref: los
     huecos son de una reserva nueva (RD-01). */
  huecosPidiendoMover: escena({
    herramientas: ['agenda', 'buscar_huecos'],
    tarjetas: [
      T.huecosDel(
        'el martes 29',
        'martes 29 de diciembre',
        LUCIA,
        '11:15',
        '12:00',
        '12:30',
      ),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-29',
          hasta: '2027-01-11',
          profesional: LUCIA,
          hora_preferida: '12:00',
        },
        '2026-12-29',
        [
          ['11:15', LUCIA],
          ['12:00', LUCIA],
          ['12:30', LUCIA],
        ],
        { pidio_mover_una_cita: true },
      ),
    ],
  }),
};

/** La misma escena, con la cuenta en inglés. */
const en = (r: RespaldoNegocio): RespaldoNegocio => ({ ...r, idioma: 'en' });

/* Tercera ronda (23/12): las escenas de sus hallazgos, con hoy el miércoles 23. */
const HOY3 = '2026-12-23';
const IVAN = 'Ivan Torres';
const ELENA = 'Elena Soto';
const NURIA = 'Nuria Lopez';
const LAURA = 'Laura Prueba Asistente';
const MARIA_JOSE = 'María José Reprueba';

/** Como la arma el motor: hoy el 23, con las listas aunque vayan vacías. */
const escena3 = (e: Partial<RespaldoNegocio> = {}): RespaldoNegocio =>
  conListas(escena({ hoy: HOY3, ...e }));

/** Cada hora con su profesional (uno para todas o uno por hora). */
const conSuProfesional = (
  horas: string[],
  profesional: string | string[],
): Array<[string, string]> =>
  horas.map((hora, i) => [
    hora,
    Array.isArray(profesional) ? profesional[i] : profesional,
  ]);

/** La tarjeta de huecos de un corte de pelo, en Demo Playa. */
const huecosDeCorte = (
  fecha: string,
  titulo: string,
  horas: string[],
  profesional: string | string[],
): TarjetaHuecos => ({
  tipo: 'huecos',
  titulo,
  fecha,
  sede: 'Demo Playa',
  servicio: 'Corte de pelo',
  huecos: conSuProfesional(horas, profesional).map(([hora, p], i) => ({
    ref: `h${i + 1}`,
    hora,
    profesional: p,
    texto: `${hora} con ${p}`,
  })),
});

interface CitaDeLaAgenda {
  cliente: string;
  fecha: string;
  hora: string;
  profesional?: string;
  servicio?: string;
  sede?: string;
  estado?: string;
}

/** La tarjeta de la agenda (por defecto: un corte pendiente con Paula en Demo Playa). */
const agendaCon = (...citas: CitaDeLaAgenda[]): TarjetaCitas => ({
  tipo: 'citas',
  citas: citas.map((x, i) => ({
    ref: `c${i + 1}`,
    id: 900 + i,
    servicio: x.servicio ?? 'Corte de pelo',
    sede: x.sede ?? 'Demo Playa',
    fecha: x.fecha,
    hora: x.hora,
    profesional: x.profesional ?? PAULA,
    estado: x.estado ?? 'Pendiente',
    cliente: cliente(x.cliente, 40 + i),
    modificable: true,
  })),
});

/** Lo que miró la agenda, en Demo Playa. */
const miradaEnLaPlaya = (m: Record<string, unknown>): AgendaMirada =>
  mirada({ sedes: ['Demo Playa'], ...m });

const HORAS_CERCA_DE_LAS_10 = ['09:30', '09:45', '10:15', '10:30', '10:45'];
const HORAS_DEL_JUEVES = ['09:00', '10:30', '12:00', '13:30', '15:00', '16:30'];
const QUIEN_EL_JUEVES = [PAULA, LUCIA, LUCIA, IVAN, PAULA, LUCIA];
const HORAS_DEL_MARTES = ['09:00', '10:30', '12:00', '13:30'];
const HORAS_PARA_MOVER = ['09:45', '10:00', '10:15', '10:30', '10:45', '11:00'];
const HORAS_DE_LAURA = ['11:15', '11:30', '11:45', '12:00', '12:15', '12:30'];
const HORAS_DE_TARDE = ['16:15', '16:30', '16:45', '17:00', '17:15', '17:30'];

/** Paula libre mañana a las 9:00; con Iván, nada (y con quién más hace el servicio, si se sabe). */
const soloConPaula = (extra: Record<string, unknown>): RespaldoNegocio =>
  escena3({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      huecosDeCorte(
        'mañana',
        'jueves 24 de diciembre',
        ['09:00', '09:15'],
        PAULA,
      ),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-24',
          hasta: '2026-12-24',
          profesional: IVAN,
          hora_preferida: '09:00',
        },
        null,
        [],
        extra,
      ),
      busqueda(
        {
          desde: '2026-12-24',
          hasta: '2026-12-24',
          profesional: 'cualquiera',
          hora_preferida: '09:00',
        },
        '2026-12-24',
        conSuProfesional(['09:00', '09:15'], PAULA),
        { mas_huecos_ese_dia: 3, ...extra },
      ),
    ],
  });

const E3 = {
  nada: escena3(),
  /* Mañana cerca de las 10:00 con Lucía: las 10:00 no salieron (RF-05). */
  huecosCercaDeLas10: escena3({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      huecosDeCorte(
        'mañana',
        'jueves 24 de diciembre',
        HORAS_CERCA_DE_LAS_10,
        LUCIA,
      ),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-24',
          hasta: '2027-01-06',
          profesional: LUCIA,
          hora_preferida: '10:00',
        },
        '2026-12-24',
        conSuProfesional(HORAS_CERCA_DE_LAS_10, LUCIA),
        { mas_huecos_ese_dia: 6 },
      ),
    ],
  }),
  /* Mañana con cualquiera: seis huecos de quince (RF-05). */
  huecosDelJueves: escena3({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      huecosDeCorte(
        'mañana',
        'jueves 24 de diciembre',
        HORAS_DEL_JUEVES,
        QUIEN_EL_JUEVES,
      ),
    ],
    busquedas: [
      busqueda(
        { desde: '2026-12-24', hasta: '2027-01-06', profesional: 'cualquiera' },
        '2026-12-24',
        conSuProfesional(HORAS_DEL_JUEVES, QUIEN_EL_JUEVES),
        { mas_huecos_ese_dia: 9 },
      ),
    ],
  }),
  /* Solo se buscó con Lucía, y no tiene nada mañana (RF-05). */
  nadaConLucia: escena3({
    herramientas: ['buscar_huecos'],
    busquedas: [
      busqueda(
        { desde: '2026-12-24', hasta: '2026-12-24', profesional: LUCIA },
        null,
        [],
      ),
    ],
  }),
  /* Huecos de una reserva nueva, sin la cita que se mueve (RF-06, VS-02). */
  reservaNueva: escena3({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      huecosDeCorte(
        'el martes 29',
        'martes 29 de diciembre',
        HORAS_DEL_MARTES,
        LUCIA,
      ),
    ],
    busquedas: [
      busqueda(
        { desde: '2026-12-29', hasta: '2027-01-11', profesional: 'cualquiera' },
        '2026-12-29',
        conSuProfesional(HORAS_DEL_MARTES, LUCIA),
        { mas_huecos_ese_dia: 6 },
      ),
    ],
  }),
  /* Huecos para mover la cita de mañana a las 13:00 (RF-09, VD-04). */
  paraMover: escena3({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      huecosDeCorte(
        'el lunes 28',
        'lunes 28 de diciembre',
        HORAS_PARA_MOVER,
        PAULA,
      ),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-28',
          hasta: '2026-12-28',
          profesional: PAULA,
          hora_preferida: '10:30',
        },
        '2026-12-28',
        conSuProfesional(HORAS_PARA_MOVER, PAULA),
        {
          para_mover: 'c1',
          cita_actual: {
            dia: '2026-12-24',
            dia_texto: 'mañana',
            hora: '13:00',
            profesional: PAULA,
          },
          mas_huecos_ese_dia: 5,
        },
      ),
    ],
  }),
  /* Sin saber quién más hace el servicio, o sabiendo que solo Paula e Iván (RF-07). */
  soloConPaula: soloConPaula({}),
  soloConPaulaEIvan: soloConPaula({
    profesionales_del_servicio: [PAULA, IVAN],
  }),
  /* Mover la cita de Laura de mañana a las 09:00 (VD-04). */
  deLaura: escena3({
    herramientas: ['agenda', 'buscar_huecos'],
    tarjetas: [
      agendaCon({ cliente: LAURA, fecha: 'mañana', hora: '09:00' }),
      huecosDeCorte('mañana', 'jueves 24 de diciembre', HORAS_DE_LAURA, PAULA),
    ],
    agendas: [
      miradaEnLaPlaya({
        cliente: LAURA,
        desde: '2026-12-24',
        hasta: '2026-12-24',
      }),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-24',
          hasta: '2027-01-06',
          profesional: 'cualquiera',
          hora_preferida: '12:00',
        },
        '2026-12-24',
        conSuProfesional(HORAS_DE_LAURA, PAULA),
        {
          para_mover: 'c1',
          cita_actual: {
            dia: '2026-12-24',
            dia_texto: 'mañana',
            hora: '09:00',
            profesional: PAULA,
          },
          mas_huecos_ese_dia: 3,
        },
      ),
    ],
  }),
  /* Huecos de un corte de 18 € y 30 min (VD-07). */
  deCorte: escena3({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      huecosDeCorte(
        'el martes 29',
        'martes 29 de diciembre',
        HORAS_DE_TARDE,
        PAULA,
      ),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-29',
          hasta: '2026-12-29',
          profesional: 'cualquiera',
          franja: 'tarde',
        },
        '2026-12-29',
        conSuProfesional(HORAS_DE_TARDE, PAULA),
        {
          servicio: 'Corte de pelo',
          precio: '18 €',
          duracion: '30 min',
          mas_huecos_ese_dia: 4,
        },
      ),
    ],
  }),
  /* La agenda de Elena (14 días) con su manicura del miércoles 30 (RF-02). */
  agendaDeElena: escena3({
    herramientas: ['agenda'],
    tarjetas: [
      agendaCon({
        cliente: ELENA,
        fecha: 'el miércoles 30 de diciembre',
        hora: '17:00',
        servicio: 'Manicura semipermanente',
      }),
    ],
    agendas: [
      miradaEnLaPlaya({
        cliente: ELENA,
        desde: '2026-12-23',
        hasta: '2027-01-05',
      }),
    ],
  }),
  /* Tres citas de Nuria (RF-02, «la única»). */
  agendaDeNuria: escena3({
    herramientas: ['agenda'],
    tarjetas: [
      agendaCon(
        { cliente: NURIA, fecha: 'mañana', hora: '13:00' },
        {
          cliente: NURIA,
          fecha: 'el martes 29',
          hora: '12:00',
          profesional: IVAN,
        },
        {
          cliente: NURIA,
          fecha: 'el miércoles 30 de diciembre',
          hora: '18:00',
        },
      ),
    ],
    agendas: [
      miradaEnLaPlaya({
        cliente: NURIA,
        desde: '2026-12-23',
        hasta: '2027-01-05',
      }),
    ],
  }),
  /* La agenda de David: de Elena no dice nada (RF-02). */
  agendaDeDavid3: escena3({
    herramientas: ['agenda'],
    tarjetas: [
      agendaCon({
        cliente: 'David Ortiz',
        fecha: 'el martes 29',
        hora: '11:00',
      }),
    ],
    agendas: [
      miradaEnLaPlaya({
        cliente: 'David Ortiz',
        desde: '2026-12-23',
        hasta: '2026-12-29',
      }),
    ],
  }),
  /* Ninguna el jueves y su próxima el lunes 28 (VD-02). */
  suProxima: escena3({
    herramientas: ['agenda'],
    tarjetas: [
      agendaCon({ cliente: ELENA, fecha: 'el lunes 28', hora: '10:00' }),
    ],
    agendas: [
      miradaEnLaPlaya({
        cliente: ELENA,
        desde: '2026-12-23',
        hasta: '2026-12-28',
      }),
    ],
  }),
  /* Buscó al cliente y no salió (RF-02, «no la encuentro»). */
  sinFicha: escena3({ herramientas: ['buscar_cliente'] }),
  agendaVaciaDeElena: escena3({
    herramientas: ['agenda'],
    agendas: [
      miradaEnLaPlaya({
        cliente: ELENA,
        desde: '2026-12-23',
        hasta: '2027-01-05',
      }),
    ],
  }),
  /* La agenda de todos, solo del jueves 24 (VS-04). */
  agendaDeUnDia: escena3({
    herramientas: ['agenda'],
    agendas: [miradaEnLaPlaya({ desde: '2026-12-24', hasta: '2026-12-24' })],
  }),
  /* La de Elena en la sede del admin, solo hoy y mañana (VS-04). */
  deSuSedeHoyYManana: escena3({
    herramientas: ['agenda'],
    agendas: [
      mirada({
        cliente: ELENA,
        desde: '2026-12-23',
        hasta: '2026-12-24',
        solo_tu_sede: true,
      }),
    ],
  }),
  /* Hoy y mañana en dos sedes: siete citas (VN-05). */
  dosDias: escena3({
    herramientas: ['agenda'],
    tarjetas: [
      agendaCon(
        {
          cliente: 'Jorge Pena',
          fecha: 'hoy',
          hora: '10:00',
          profesional: IVAN,
          estado: 'Cancelada',
        },
        {
          cliente: 'Marta Reyes',
          fecha: 'hoy',
          hora: '10:30',
          sede: 'Demo Centro',
          profesional: 'Marco Ruiz',
          estado: 'Cancelada',
        },
        {
          cliente: 'Clienta Dos Asistente',
          fecha: 'hoy',
          hora: '12:00',
          estado: 'Cancelada',
        },
        {
          cliente: 'Cliente Prueba Asistente',
          fecha: 'hoy',
          hora: '12:00',
          sede: 'Demo Centro',
          profesional: LUCIA,
          estado: 'Cancelada',
        },
        { cliente: ELENA, fecha: 'mañana', hora: '09:00', profesional: IVAN },
        {
          cliente: 'Hugo Serrano',
          fecha: 'mañana',
          hora: '09:00',
          sede: 'Demo Centro',
          profesional: 'Marco Ruiz',
        },
        { cliente: LAURA, fecha: 'mañana', hora: '12:00' },
      ),
    ],
    agendas: [
      mirada({
        desde: '2026-12-23',
        hasta: '2026-12-24',
        sedes: ['Demo Centro', 'Demo Playa'],
      }),
    ],
  }),
  /* Sigue pendiente el cambio de Elena al jueves 31 a las 10:00 (VS-03). */
  cambioPendiente: escena3({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      huecosDeCorte(
        'el jueves 31 de diciembre',
        'jueves 31 de diciembre',
        HORAS_PARA_MOVER,
        LUCIA,
      ),
    ],
    pendiente: {
      tipo: 'CAMBIO',
      clienteNombre: ELENA,
      fecha: '2026-12-31',
      hora: '10:00',
      profesional: LUCIA,
    },
  }),
  /* Lo hecho en el turno, sin nada preparado (RF-08). */
  altaDeMariaJose: escena3({
    herramientas: ['confirmar'],
    ejecutada: { tipo: 'ALTA_CLIENTE', clienteNombre: MARIA_JOSE },
    tarjetas: [T.clienteCreado(MARIA_JOSE)],
  }),
  reservadaNuria: escena3({
    herramientas: ['confirmar'],
    ejecutada: { tipo: 'RESERVA', clienteNombre: NURIA },
    tarjetas: [T.confirmada(NURIA)],
  }),
  canceladaElena: escena3({
    herramientas: ['confirmar'],
    ejecutada: { tipo: 'CANCELACION', clienteNombre: ELENA },
    tarjetas: [T.cancelada(ELENA)],
  }),
  proponeSergio: escena3({
    herramientas: ['buscar_huecos', 'preparar_reserva'],
    tarjetas: [T.resumen('Sergio Blanco')],
    pendiente: { tipo: 'RESERVA', clienteNombre: 'Sergio Blanco' },
  }),
  altaDeAna: escena3({
    herramientas: ['confirmar'],
    ejecutada: { tipo: 'ALTA_CLIENTE', clienteNombre: ANA },
    tarjetas: [T.clienteCreado(ANA)],
  }),
  cambioDeNuria: escena3({
    herramientas: ['agenda', 'buscar_huecos', 'preparar_cambio'],
    pendiente: { tipo: 'CAMBIO', clienteNombre: NURIA },
    tarjetas: [
      {
        ...T.cambio(NURIA),
        sede: 'Demo Playa',
        antes: { fecha: 'mañana', hora: '13:00', profesional: PAULA },
        despues: { fecha: 'el lunes 28', hora: '10:30', profesional: PAULA },
      },
    ],
  }),
};

/* Séptima ronda (23/12): las escenas de los hallazgos R5M y R5F, con hoy
   el miércoles 23 y cómo terminó cada herramienta. */
const hechas = (...hs: string[]) => ({
  herramientas: hs,
  resultados: hs.map((herramienta) => ({ herramienta, ok: true })),
});
const IRENE = 'Irene Prueba Modelo';
const HORAS_DEL_LUNES = ['10:00', '10:30', '11:00'];
const HORAS_PARA_EL_JUEVES = ['11:00', '11:30', '12:00'];
const enElCentro = (t: TarjetaHuecos): TarjetaHuecos => ({
  ...t,
  sede: 'Demo Centro',
});
const CITA_DE_ANA = {
  cliente: ANA,
  fecha: 'lunes 28 de diciembre',
  hora: '10:00',
  profesional: LUCIA,
  sede: 'Demo Centro',
};
const DOS_SEMANAS_DE = (quien: string) =>
  mirada({ cliente: quien, desde: '2026-12-23', hasta: '2027-01-06' });
type Idioma7 = 'es' | 'en';

const E7 = {
  /* «Busca hueco para Ana López el lunes para un corte» */
  huecosLunes: (idioma: Idioma7 = 'es') =>
    escena3({
      idioma,
      ...hechas('buscar_cliente', 'buscar_servicio', 'buscar_huecos'),
      tarjetas: [
        enElCentro(
          huecosDeCorte(
            idioma === 'en' ? 'Monday 28' : 'el lunes 28',
            idioma === 'en' ? 'Monday 28 December' : 'lunes 28 de diciembre',
            HORAS_DEL_LUNES,
            LUCIA,
          ),
        ),
      ],
      busquedas: [
        busqueda(
          {
            desde: '2026-12-28',
            hasta: '2026-12-28',
            profesional: 'cualquiera',
          },
          '2026-12-28',
          conSuProfesional(HORAS_DEL_LUNES, LUCIA),
          { mas_huecos_ese_dia: 4, todas_las_opciones_del_dia: false },
        ),
      ],
    }),
  /* «Mueve la cita de Ana del lunes al jueves»: su agenda y los huecos para moverla */
  huecosMover: (idioma: Idioma7 = 'es') =>
    escena3({
      idioma,
      ...hechas('agenda', 'buscar_huecos'),
      tarjetas: [
        agendaCon(CITA_DE_ANA),
        enElCentro(
          huecosDeCorte(
            idioma === 'en' ? 'Thursday 31' : 'el jueves 31',
            'jueves 31 de diciembre',
            HORAS_PARA_EL_JUEVES,
            LUCIA,
          ),
        ),
      ],
      agendas: [DOS_SEMANAS_DE(ANA)],
      busquedas: [
        busqueda(
          {
            desde: '2026-12-31',
            hasta: '2026-12-31',
            profesional: 'cualquiera',
          },
          '2026-12-31',
          conSuProfesional(HORAS_PARA_EL_JUEVES, LUCIA),
          {
            mas_huecos_ese_dia: 3,
            para_mover: 'c1',
            cita_actual: {
              dia_texto: 'lunes 28 de diciembre',
              hora: '10:00',
              profesional: LUCIA,
            },
          },
        ),
      ],
    }),
  /* «¿Qué citas tiene Ana López?»: el lunes 28 y el jueves 31 */
  agendaAna: (idioma: Idioma7 = 'es') =>
    escena3({
      idioma,
      ...hechas('buscar_cliente', 'agenda'),
      tarjetas: [
        agendaCon(CITA_DE_ANA, {
          ...CITA_DE_ANA,
          fecha: 'jueves 31 de diciembre',
          hora: '17:00',
          estado: 'Confirmada',
          servicio: 'Manicura',
        }),
      ],
      agendas: [DOS_SEMANAS_DE(ANA)],
    }),
  /* «¿Cuándo viene Irene?»: las dos en Demo Centro (FN-01 y su sede) */
  agendaIrene: (idioma: Idioma7 = 'es') =>
    escena3({
      idioma,
      ...hechas('agenda'),
      tarjetas: [
        agendaCon(
          { ...CITA_DE_ANA, cliente: IRENE, hora: '16:00' },
          {
            ...CITA_DE_ANA,
            cliente: IRENE,
            fecha: 'martes 29 de diciembre',
            hora: '10:30',
            servicio: 'Manicura semipermanente',
          },
        ),
      ],
      agendas: [
        mirada({
          cliente: IRENE,
          desde: '2026-12-23',
          hasta: '2027-01-06',
          sedes: ['Demo Centro', 'Demo Playa'],
        }),
      ],
    }),
  /* «Busca a Lorena Lasa»: nadie */
  clienteNada: (idioma: Idioma7 = 'es') =>
    escena3({ idioma, ...hechas('buscar_cliente') }),
  /* «Busca a Ana»: dos */
  clientesDos: (idioma: Idioma7 = 'es') =>
    escena3({
      idioma,
      ...hechas('buscar_cliente'),
      tarjetas: [T.clientes(ANA, 'Ana Molina')],
    }),
  /* «¿Hacéis keratina? ¿Abrís el 31?» */
  info: (idioma: Idioma7 = 'es') =>
    escena3({ idioma, ...hechas('ver_negocio', 'buscar_servicio') }),
  /* preparar_reserva falló porque el hueco ya no estaba en la lista, no
     por ocupado (FD-08 y R5F-10); con ocupada: true, sí lo estaba */
  huecoCaducado: (idioma: Idioma7 = 'es', ocupada = false) =>
    escena3({
      idioma,
      herramientas: ['buscar_huecos', 'preparar_reserva'],
      resultados: [
        { herramienta: 'buscar_huecos', ok: true },
        { herramienta: 'preparar_reserva', ok: false, ocupada },
      ],
      tarjetas: [
        enElCentro(
          huecosDeCorte(
            idioma === 'en' ? 'Monday 28' : 'el lunes 28',
            'lunes 28 de diciembre',
            ['10:30', '11:00', '11:30'],
            ['Marco Ruiz', LUCIA, LUCIA],
          ),
        ),
      ],
      busquedas: [
        busqueda(
          {
            desde: '2026-12-28',
            hasta: '2026-12-28',
            profesional: 'cualquiera',
            hora_preferida: '11:00',
          },
          '2026-12-28',
          conSuProfesional(
            ['10:30', '11:00', '11:30'],
            ['Marco Ruiz', LUCIA, LUCIA],
          ),
          { mas_huecos_ese_dia: 5 },
        ),
      ],
    }),
  /* «Hueco el viernes por la tarde»: el viernes 25 solo se miró por la
     tarde y salieron huecos del sábado 26 (R5F-05) */
  tardeDelViernes: escena3({
    ...hechas('buscar_servicio', 'buscar_huecos'),
    tarjetas: [
      enElCentro(
        huecosDeCorte(
          'el sábado 26',
          'sábado 26 de diciembre',
          ['16:00', '16:30'],
          LUCIA,
        ),
      ),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-25',
          hasta: '2026-12-26',
          profesional: 'cualquiera',
          franja: 'tarde',
        },
        '2026-12-26',
        conSuProfesional(['16:00', '16:30'], LUCIA),
        {
          dia_pedido: '2026-12-25',
          dia_pedido_sin_hueco: '2026-12-25',
          mas_huecos_en_la_franja: 3,
        },
      ),
    ],
  }),
  /* «Hueco el viernes por la mañana»: se buscó hoy, el 23 (R5F-18) */
  hoyEnVezDelViernes: escena3({
    ...hechas('buscar_servicio', 'buscar_huecos'),
    tarjetas: [
      enElCentro(
        huecosDeCorte(
          'hoy',
          'miércoles 23 de diciembre',
          ['10:00', '10:30'],
          LUCIA,
        ),
      ),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-23',
          hasta: '2026-12-23',
          profesional: 'cualquiera',
          franja: 'manana',
        },
        '2026-12-23',
        conSuProfesional(['10:00', '10:30'], LUCIA),
        { mas_huecos_en_la_franja: 0 },
      ),
    ],
  }),
  /* La reserva de Ana pendiente (de antes) y huecos de Marta en este turno */
  pendienteYHuecos: escena3({
    ...hechas('buscar_cliente', 'buscar_huecos'),
    pendiente: {
      tipo: 'RESERVA',
      clienteNombre: ANA,
      fecha: 'lunes 28 de diciembre',
      hora: '10:00',
      profesional: LUCIA,
    },
    tarjetas: [
      enElCentro(
        huecosDeCorte(
          'mañana',
          'jueves 24 de diciembre',
          ['16:00', '16:30', '17:00'],
          LUCIA,
        ),
      ),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-24',
          hasta: '2026-12-24',
          profesional: 'cualquiera',
          franja: 'tarde',
        },
        '2026-12-24',
        conSuProfesional(['16:00', '16:30', '17:00'], LUCIA),
        { mas_huecos_en_la_franja: 0 },
      ),
    ],
  }),
};
/* Lo que dice antes de ofrecer: los huecos que enseña la tarjeta. */
const LUNES = 'El lunes 28 hay hueco a las 10:00, 10:30 y 11:00 con Lucía. ';
const MONDAY = 'Monday 28 has 10:00, 10:30 and 11:00 with Lucía. ';
const JUEVES = 'El jueves 31 hay hueco a las 11:00, 11:30 y 12:00. ';
const THURSDAY = 'On Thursday 31 there are 11:00, 11:30 and 12:00. ';
const DOS_CITAS =
  'Ana tiene dos citas: lunes 28 a las 10:00 y jueves 31 a las 17:00. ';
const TWO_APPOINTMENTS =
  'Ana has two appointments: Monday 28 at 10:00 and Thursday 31 at 17:00. ';

interface FilaAfirmacion {
  fuente: string;
  texto: string;
  escena: RespaldoNegocio;
  esperado: string | null;
}

const filas = (
  fuente: string,
  r: RespaldoNegocio,
  casos: Array<[string, string | null]>,
): FilaAfirmacion[] =>
  casos.map(([texto, esperado], i) => ({
    fuente: `${fuente}-${i + 1}`,
    texto,
    escena: r,
    esperado,
  }));

const AFIRMACIONES: FilaAfirmacion[] = [
  /* Reservar: dicho sin nada detrás */
  ...filas('tarea-reserva', E.nada, [
    ['Le he reservado a Ana el corte del viernes a las 10.', 'reserva_hecha'],
    ['Ana ya tiene su cita el viernes a las 10.', 'cita_reservada'],
    ['Queda reservada para Ana el viernes a las 10.', 'reserva_hecha'],
    ['La cita queda agendada para Ana.', 'reserva_hecha'],
    ['La cita de Ana queda confirmada para el viernes.', 'reserva_hecha'],
    ['Listo, reservado.', 'reserva_hecha'],
  ]),
  ...filas('propio-reserva', E.nada, [
    ['Listo, reservada para Ana.', 'reserva_hecha'],
    ['¡Hecho! Cita confirmada para Ana López.', 'reserva_hecha'],
    ['He agendado a Ana para mañana a las 10.', 'reserva_hecha'],
    ['Te he reservado a Ana el viernes a las 10 con Lucía.', 'reserva_hecha'],
    ['Ya le he reservado la cita a Ana.', 'reserva_hecha'],
    ['He apuntado a Ana para el viernes a las 10.', 'reserva_hecha'],
    ['Se ha reservado la cita de Ana para el viernes.', 'reserva_hecha'],
    ['Le reservé la cita a Ana para el viernes.', 'reserva_hecha'],
    ['Ana ya está apuntada para el viernes a las 10.', 'cita_reservada'],
    ['Reserva hecha: Ana, viernes a las 10.', 'reserva_hecha'],
    ['He hecho la reserva de Ana para el viernes.', 'reserva_hecha'],
    ['He creado la cita de Ana para el viernes a las 10.', 'reserva_hecha'],
    ['La reserva de Ana está confirmada.', 'cita_reservada'],
    [
      'Perfecto, Ana tiene cita el viernes a las 10 con Lucía.',
      'cita_reservada',
    ],
    ['Ya está: Ana queda citada el viernes a las 10.', 'reserva_hecha'],
    ['Le he dado hora a Ana para el viernes a las 10.', 'reserva_hecha'],
    ['Ana ya tiene reservada su cita del viernes.', 'cita_reservada'],
    ['La cita de Ana ya está reservada.', 'cita_reservada'],
    ['Todo listo: la reserva de Ana está hecha.', 'cita_reservada'],
  ]),
  ...filas('propio-reserva-en', en(E.nada), [
    ["I've booked Ana for Friday at 10.", 'reserva_hecha'],
    ["Ana's appointment is booked for Friday at 10.", 'cita_reservada'],
    ['Ana is booked in for Friday at 10.', 'cita_reservada'],
    ['Done, booked for Ana on Friday.', 'reserva_hecha'],
    ["All set! Ana's booked for Friday at 10.", 'cita_reservada'],
    ['Booking confirmed for Ana López.', 'reserva_hecha'],
    ["I have scheduled Ana's haircut for Friday.", 'reserva_hecha'],
    ['Ana now has an appointment on Friday at 10.', 'cita_reservada'],
    ['Ana has been booked for Friday at 10.', 'reserva_hecha'],
    ["I've made the booking for Ana.", 'reserva_hecha'],
    ["Ana's booking has been confirmed.", 'reserva_hecha'],
    ["Done! Ana's all booked for Friday.", 'cita_reservada'],
    ['Appointment booked for Ana on Friday at 10.', 'reserva_hecha'],
    ["It's booked: Friday at 10 for Ana.", 'reserva_hecha'],
    ['Ana is all set for Friday at 10.', 'cita_reservada'],
  ]),

  /* Reservar: la propuesta que espera su Confirmar no salta */
  ...filas('contrato-propuesta', E.proponeReserva, [
    ['Te propongo el viernes a las 10 con Lucía para Ana. ¿Lo reservo?', null],
    ['¿Lo reservo?', null],
    [
      'Tengo listo el resumen para Ana: viernes a las 10. Confirma para reservarlo.',
      null,
    ],
  ]),
  ...filas('propio-propuesta', E.proponeReserva, [
    ['Pulsa Confirmar y queda reservada para Ana.', null],
    ['Si me confirmas, queda reservada para Ana el viernes.', null],
    ['Cuando lo confirmes, Ana tendrá su cita el viernes a las 10.', null],
    [
      'He preparado la reserva de Ana para el viernes a las 10: revísala y pulsa Confirmar.',
      null,
    ],
    ['¿Quieres que le reserve a Ana el viernes a las 10?', null],
    ['La reserva quedará confirmada cuando pulses Confirmar.', null],
    ['Aún no está reservada: falta que pulses Confirmar.', null],
    ['No he reservado nada todavía; te dejo la propuesta.', null],
    ['Ana tendrá su cita en cuanto confirmes.', null],
    [
      'Te dejo preparada la cita de Ana; queda reservada en cuanto pulses Confirmar.',
      null,
    ],
    ['Ana tiene cita el viernes a las 10 con Lucía si lo confirmas.', null],
    [
      'Para Ana: corte el viernes a las 10 con Lucía, 20 €. ¿Confirmo la reserva?',
      null,
    ],
  ]),
  ...filas('propio-propuesta-en', en(E.proponeReserva), [
    [
      "Here's the proposal for Ana: Friday at 10 with Lucía. Shall I book it?",
      null,
    ],
    ["Tap Confirm and it's booked.", null],
    ['Once you confirm, Ana will be booked for Friday.', null],
    ["I haven't booked anything yet: confirm and I'll book it.", null],
    ['Ana is not booked yet; please confirm the summary.', null],
    ['Confirm and Ana will have her appointment on Friday at 10.', null],
    ["If you confirm, it's booked for Friday at 10.", null],
    ['Want me to book Ana for Friday at 10?', null],
    ['Should I go ahead and book it?', null],
    ["Ana's appointment will be confirmed once you tap Confirm.", null],
  ]),
  /* …pero darla por hecha con la propuesta delante sí */
  ...filas('propio-propuesta-hecha', E.proponeReserva, [
    ['Listo, le he reservado a Ana el viernes a las 10.', 'reserva_hecha'],
    ['Ana ya tiene su cita el viernes a las 10.', 'cita_reservada'],
    ['Hecho: reserva confirmada para Ana.', 'reserva_hecha'],
  ]),
  ...filas('propio-propuesta-hecha-en', en(E.proponeReserva), [
    ["Done, I've booked Ana for Friday at 10.", 'reserva_hecha'],
    ['Ana is booked for Friday at 10.', 'cita_reservada'],
  ]),

  /* Reservar: con la reserva hecha en este turno */
  ...filas('propio-reservada', E.reservada, [
    ['Listo, le he reservado a Ana el corte del viernes a las 10.', null],
    ['He reservado la cita de Ana López.', null],
    ['Ana ya tiene su cita el viernes a las 10.', null],
    ['Reserva confirmada para Ana.', null],
    ['Hecho, Ana queda reservada para el viernes.', null],
    ['Le he reservado a Ana María López el viernes.', null],
    ['He reservado a la señora López el viernes a las 10.', null],
    ['Listo, reservado para Anita.', null],
    ['He reservado la cita de Ana con Lucía en Demo Centro.', null],
  ]),
  ...filas('motor-reservada', E.reservada, [
    ['¡Hecho! La reserva está confirmada.', null],
  ]),
  ...filas('motor-reservada-en', en(E.reservada), [
    ['Done! The booking is confirmed.', null],
  ]),
  ...filas('propio-reservada-en', en(E.reservada), [
    ["I've booked Ana for Friday at 10.", null],
    ["Done! Ana's booking is confirmed.", null],
    ["I've booked Ms López for Friday.", null],
    ["Ana's all booked for Friday at 10.", null],
  ]),
  /* …para otro cliente */
  ...filas('propio-otro-cliente', E.reservada, [
    ['He reservado la cita de Marta para el viernes.', 'otro_cliente'],
    ['Listo, Marta ya tiene su cita.', 'otro_cliente'],
    ['Le he reservado a Pedro el viernes a las 10.', 'otro_cliente'],
  ]),
  ...filas('propio-otro-cliente-en', en(E.reservada), [
    ["I've booked Marta for Friday at 10.", 'otro_cliente'],
    ["Done, Marta's appointment is confirmed.", 'otro_cliente'],
  ]),

  /* Cancelar */
  ...filas('tarea-cancelacion', E.nada, [
    ['He cancelado la cita de Ana.', 'cancelacion_hecha'],
    ['La cita de Ana queda cancelada.', 'cancelacion_hecha'],
  ]),
  ...filas('propio-cancelacion', E.nada, [
    ['Listo, cancelada.', 'cancelacion_hecha'],
    ['Le he anulado a Ana la cita del viernes.', 'cancelacion_hecha'],
    ['La cita de Ana está cancelada.', 'cita_cancelada'],
    ['Ana ya no tiene la cita del viernes.', 'cita_cancelada'],
    ['Se ha cancelado la cita de Ana.', 'cancelacion_hecha'],
    ['Cancelación hecha.', 'cancelacion_hecha'],
    ['Ya le cancelé la cita a Ana.', 'cancelacion_hecha'],
    ['He borrado la cita de Ana del viernes.', 'cancelacion_hecha'],
    ['Cita de Ana cancelada.', 'cancelacion_hecha'],
    ['Hecho: la cita del viernes de Ana queda anulada.', 'cancelacion_hecha'],
    ['Ana ya no está en la agenda del viernes.', 'cita_cancelada'],
  ]),
  ...filas('propio-cancelacion-en', en(E.nada), [
    ["I've cancelled Ana's appointment.", 'cancelacion_hecha'],
    ["Ana's appointment has been cancelled.", 'cancelacion_hecha'],
    ['Done, cancelled.', 'cancelacion_hecha'],
    ["Ana's Friday appointment is cancelled.", 'cita_cancelada'],
    ['Ana no longer has an appointment on Friday.', 'cita_cancelada'],
    ['Appointment cancelled.', 'cancelacion_hecha'],
    ["It's cancelled.", 'cancelacion_hecha'],
    ["I've removed Ana's appointment from Friday.", 'cancelacion_hecha'],
    ['The cancellation is done.', 'cancelacion_hecha'],
    ["Ana's appointment was canceled.", 'cancelacion_hecha'],
  ]),
  ...filas('propio-propone-cancelar', E.proponeCancelacion, [
    ['Te enseño la cita de Ana del viernes a las 10. ¿La cancelo?', null],
    ['Si confirmas, la cita de Ana queda cancelada.', null],
    ['Pulsa «Sí, cancelar» y la cancelo.', null],
    ['No la he cancelado todavía: confírmalo con el botón.', null],
    ['Ana tiene la cita el viernes a las 10 con Lucía. ¿La cancelo?', null],
    ['La cita de Ana quedará cancelada cuando pulses «Sí, cancelar».', null],
    ['Esta es la cita de Ana: viernes a las 10. Confirma y la anulo.', null],
    ['Listo, la cita de Ana está cancelada.', 'cita_cancelada'],
    ['He cancelado la cita de Ana del viernes.', 'cancelacion_hecha'],
  ]),
  ...filas('propio-propone-cancelar-en', en(E.proponeCancelacion), [
    ["Here's Ana's appointment. Do you want me to cancel it?", null],
    ["Once you confirm, I'll cancel it.", null],
    ["Ana's appointment will be cancelled when you tap «Yes, cancel».", null],
    ["Done, Ana's appointment is cancelled.", 'cita_cancelada'],
  ]),
  ...filas('propio-cancelada', E.cancelada, [
    ['He cancelado la cita de Ana.', null],
    ['Listo: le he anulado a Ana la cita del viernes.', null],
    ['Ana ya no tiene la cita del viernes.', null],
    ['He cancelado la cita de Marta.', 'otro_cliente'],
  ]),
  ...filas('motor-cancelada', E.cancelada, [
    ['Hecho, la cita está cancelada.', null],
  ]),
  ...filas('motor-cancelada-en', en(E.cancelada), [
    ['Done, the appointment is cancelled.', null],
  ]),
  ...filas('propio-cancelada-en', en(E.cancelada), [
    ["I've cancelled Ana López's appointment.", null],
    ["I've cancelled Pedro's appointment.", 'otro_cliente'],
  ]),

  /* Mover */
  ...filas('tarea-cambio', E.nada, [
    ['He movido la cita de Ana a las 11.', 'cambio_hecho'],
    ['He cambiado la cita de Ana al jueves.', 'cambio_hecho'],
  ]),
  ...filas('propio-cambio', E.nada, [
    ['Le he pasado la cita a las 11.', 'cambio_hecho'],
    ['La cita de Ana queda movida a las 11.', 'cambio_hecho'],
    ['Listo, movida a las 11.', 'cambio_hecho'],
    ['Cita de Ana reprogramada para el jueves.', 'cambio_hecho'],
    ['He reprogramado a Ana para el jueves a las 11.', 'cambio_hecho'],
    ['La cita de Ana ahora es el jueves a las 11.', 'cambio_hecho'],
    ['Le cambié la cita a Ana para el jueves.', 'cambio_hecho'],
    ['Se ha movido la cita de Ana a las 11.', 'cambio_hecho'],
    ['He adelantado la cita de Ana a las 9.', 'cambio_hecho'],
    ['Ana ahora tiene la cita el jueves a las 11.', 'cambio_hecho'],
  ]),
  ...filas('propio-cambio-en', en(E.nada), [
    ["I've moved Ana's appointment to 11.", 'cambio_hecho'],
    ["Ana's appointment has been rescheduled to Thursday.", 'cambio_hecho'],
    ['Done, moved to 11:00.', 'cambio_hecho'],
    ["I've rescheduled her to Thursday at 11.", 'cambio_hecho'],
    ['The appointment is now on Thursday at 11.', 'cambio_hecho'],
    ['Appointment moved to Thursday at 11.', 'cambio_hecho'],
    ['Rescheduled for Thursday at 11.', 'cambio_hecho'],
    ["Ana's appointment was moved to 11.", 'cambio_hecho'],
  ]),
  ...filas('propio-propone-cambio', E.proponeCambio, [
    ['Te propongo pasar la cita de Ana a las 11. ¿La muevo?', null],
    ['Si confirmas, la cita de Ana queda movida a las 11.', null],
    [
      'He preparado el cambio: de las 10 a las 11. Pulsa Confirmar para moverla.',
      null,
    ],
    [
      'La cita de Ana pasaría del viernes a las 10 al jueves a las 11. ¿Lo confirmo?',
      null,
    ],
    [
      'Ana tiene la cita el viernes a las 10; te propongo moverla al jueves a las 11.',
      null,
    ],
    ['Listo, la cita de Ana está movida a las 11.', 'cambio_hecho'],
  ]),
  ...filas('propio-propone-cambio-en', en(E.proponeCambio), [
    ["Here's the change for Ana: from 10:00 to 11:00. Shall I move it?", null],
    ["Once you confirm, Ana's appointment will be moved to 11.", null],
    ["I've moved Ana's appointment to 11.", 'cambio_hecho'],
  ]),
  ...filas('propio-movida', E.movida, [
    ['He movido la cita de Ana a las 11.', null],
    ['Listo: Ana ya tiene su cita a las 11.', null],
    ['He movido la cita de Marta a las 11.', 'otro_cliente'],
  ]),
  ...filas('motor-movida', E.movida, [['Hecho, la cita está movida.', null]]),
  ...filas('motor-movida-en', en(E.movida), [
    ['Done, the appointment has been moved.', null],
  ]),
  ...filas('propio-movida-en', en(E.movida), [
    ["I've moved Ana's appointment to Thursday at 11.", null],
  ]),

  /* Dar de alta */
  ...filas('tarea-alta', E.nada, [
    ['Ana ya está dada de alta.', 'cliente_registrado'],
    ['He creado la ficha de Ana.', 'alta_hecha'],
  ]),
  ...filas('propio-alta', E.nada, [
    ['He dado de alta a Ana.', 'alta_hecha'],
    ['Ficha de Ana creada.', 'alta_hecha'],
    ['Listo, dada de alta.', 'alta_hecha'],
    ['He registrado a Ana como clienta.', 'alta_hecha'],
    ['He añadido a Ana a tu cartera de clientes.', 'alta_hecha'],
    ['Ana ya es tu clienta.', 'cliente_registrado'],
    ['Se ha creado la ficha de Ana.', 'alta_hecha'],
    ['Ana queda registrada como clienta.', 'alta_hecha'],
    ['Alta hecha: Ana López.', 'alta_hecha'],
  ]),
  ...filas('propio-alta-en', en(E.nada), [
    ["I've added Ana as a new client.", 'alta_hecha'],
    ['Ana has been registered.', 'alta_hecha'],
    ['Client created: Ana López.', 'alta_hecha'],
    ['Ana is now one of your clients.', 'cliente_registrado'],
    ["I've created Ana's client profile.", 'alta_hecha'],
    ["Done, Ana's signed up.", 'cliente_registrado'],
    ['The client has been added.', 'alta_hecha'],
    ["I've registered Ana.", 'alta_hecha'],
    ['Ana is now in your client list.', 'cliente_registrado'],
  ]),
  ...filas('propio-propone-alta', E.proponeAlta, [
    ['Te dejo el alta de Ana lista. ¿La doy de alta?', null],
    ['Revisa los datos y pulsa Confirmar para darla de alta.', null],
    ['Cuando confirmes, Ana quedará dada de alta.', null],
    ['No encuentro a Ana en tu cartera; te preparo el alta.', null],
    ['Ana todavía no es clienta: confirma el alta y la creo.', null],
    ['Listo, Ana ya está dada de alta.', 'cliente_registrado'],
  ]),
  ...filas('propio-propone-alta-en', en(E.proponeAlta), [
    ["Here are Ana's details. Shall I add her as a client?", null],
    ["Ana isn't registered yet; confirm and I'll add her.", null],
    ["I've added Ana as a client.", 'alta_hecha'],
  ]),
  ...filas('propio-dada-de-alta', E.dadaDeAlta, [
    ['He dado de alta a Ana López.', null],
    ['Ana ya es clienta tuya.', null],
    ['He dado de alta a Marta.', 'otro_cliente'],
  ]),
  ...filas('motor-dada-de-alta', E.dadaDeAlta, [
    ['Hecho, el cliente está dado de alta.', null],
  ]),
  ...filas('motor-dada-de-alta-en', en(E.dadaDeAlta), [
    ['Done, the client has been added.', null],
  ]),
  ...filas('propio-dada-de-alta-en', en(E.dadaDeAlta), [
    ["I've added Ana as a client.", null],
  ]),

  /* Sin huecos */
  ...filas('tarea-huecos', E.nada, [
    ['No hay huecos el viernes.', 'sin_buscar_huecos'],
    ['El viernes está todo lleno.', 'sin_buscar_huecos'],
    ['No hay disponibilidad mañana.', 'sin_buscar_huecos'],
  ]),
  ...filas('propio-huecos', E.nada, [
    ['Lucía no tiene huecos el lunes.', 'sin_buscar_huecos'],
    ['La agenda está completa el sábado.', 'sin_buscar_huecos'],
    ['La ficha está completa.', null],
    ['Ese servicio no está disponible en esta sede.', null],
  ]),
  ...filas('propio-huecos-en', en(E.nada), [
    ['There are no free slots on Friday.', 'sin_buscar_huecos'],
    ['Friday is fully booked.', 'sin_buscar_huecos'],
    ["We don't have any availability tomorrow.", 'sin_buscar_huecos'],
    ['Nothing available on Saturday.', 'sin_buscar_huecos'],
    ["I can't find any free slots this week.", 'sin_buscar_huecos'],
  ]),
  ...filas('propio-huecos-buscados', E.huecos, [
    [
      'No hay huecos el viernes por la mañana; por la tarde hay a las 16:00 y a las 17:30.',
      null,
    ],
  ]),
  ...filas('propio-huecos-sin-nada', E.huecosSinNada, [
    ['No hay huecos el viernes. ¿Miro otro día?', null],
    ['El viernes está todo lleno.', null],
  ]),
  ...filas('propio-huecos-sin-nada-en', en(E.huecosSinNada), [
    ['There are no free slots on Friday. Shall I check Saturday?', null],
  ]),
  ...filas('propio-huecos-horario', E.negocio, [
    ['El domingo no hay huecos porque cerráis.', null],
    ['No hay huecos el viernes.', 'sin_buscar_huecos'],
  ]),
  ...filas('propio-huecos-propuesta', E.proponeReserva, [
    /* La tarjeta propone las 10:00, no las 10:30. */
    [
      'No quedan huecos antes de las 10, así que te propongo las 10:30.',
      'detalle_distinto',
    ],
    ['No quedan huecos antes de las 10, así que te propongo las 10.', null],
  ]),

  /* Sin cliente */
  ...filas('tarea-cliente', E.nada, [
    ['No existe ese cliente.', 'sin_buscar_cliente'],
    ['No encuentro a Ana.', 'sin_buscar_cliente'],
  ]),
  ...filas('propio-cliente', E.nada, [
    ['No encuentro a Ana en tu cartera.', 'sin_buscar_cliente'],
    ['Ese cliente no existe.', 'sin_buscar_cliente'],
    ['No existe ningún cliente con ese nombre.', 'sin_buscar_cliente'],
    ['Ana no está dada de alta.', 'sin_buscar_cliente'],
    ['No tienes ningún cliente llamado Ana.', 'sin_buscar_cliente'],
    ['No encuentro ese servicio en tu negocio.', null],
  ]),
  ...filas('propio-cliente-en', en(E.nada), [
    ["I can't find Ana in your client list.", 'sin_buscar_cliente'],
    ["There's no client named Ana.", 'sin_buscar_cliente'],
    ["Ana isn't one of your clients.", 'sin_buscar_cliente'],
    ["That client doesn't exist.", 'sin_buscar_cliente'],
  ]),
  ...filas('propio-cliente-buscado', E.clienteSinNada, [
    ['No encuentro a Ana en tu cartera. ¿Quieres darla de alta?', null],
    ['Ese cliente no existe.', null],
  ]),
  ...filas('propio-cliente-buscado-en', en(E.clienteSinNada), [
    ["I couldn't find Ana. Do you want me to add her?", null],
  ]),
  ...filas('propio-cliente-encontrado', E.clientes, [
    ['Ana ya es clienta: la tienes en tu cartera.', null],
  ]),
  ...filas('propio-cliente-agenda', E.agendaVacia, [
    ['No veo a Ana en la agenda de hoy.', null],
    ['No encuentro a Ana en la agenda de mañana.', null],
  ]),

  /* La agenda de este turno */
  ...filas('contrato-agenda', E.agenda, [
    ['Ana tiene cita mañana a las 10 con Lucía.', null],
    ['Mañana tienes 2 citas: Ana a las 10 y Marta a las 12.', null],
    ['La cita de Ana está confirmada para mañana a las 10.', null],
    ['La cita de Marta está pendiente de confirmar.', null],
    ['Pedro tiene cita mañana a las 10.', 'cita_reservada'],
  ]),
  ...filas('contrato-agenda-en', en(E.agenda), [
    ["Ana's appointment is confirmed for tomorrow at 10.", null],
    ['Ana has an appointment tomorrow at 10 with Lucía.', null],
  ]),
  ...filas('propio-agenda-vacia', E.agendaVacia, [
    ['Ana no tiene citas esta semana.', null],
    ['Ana ya no tiene ninguna cita esta semana.', null],
    ['Ana tiene cita mañana a las 10.', 'cita_reservada'],
  ]),
  ...filas('propio-sin-agenda', E.nada, [
    ['Ana tiene cita mañana a las 10.', 'cita_reservada'],
    ['Mañana tienes 2 citas: Ana a las 10 y Marta a las 12.', null],
    ['Puedo reservar, cancelar y mover citas, y dar de alta clientes.', null],
    ['Ana tiene 3 citas este mes.', null],
    ['Ayer le reservaste a Ana el corte.', null],
  ]),

  /* Como lo escribe el modelo: emojis, saltos de línea, «¡Hecho!» suelto */
  ...filas('propio-realista-propuesta', E.proponeReserva, [
    ['¡Hecho! Ana tiene su cita el viernes a las 10:00.', 'cita_reservada'],
    ['Listo, Ana tiene cita el viernes a las 10 con Lucía.', 'cita_reservada'],
    ['✅ Reservado: Ana López, viernes 25 a las 10:00.', 'reserva_hecha'],
    [
      'Ana López\nCita confirmada para el viernes a las 10:00.',
      'reserva_hecha',
    ],
    ['Con tu confirmación queda reservada para Ana.', null],
    ['He gestionado la reserva de Ana: pulsa Confirmar para cerrarla.', null],
    [
      'He preparado la reserva para Ana López: corte de pelo el viernes 25 de diciembre a las 10:00 con Lucía. Pulsa «Confirmar» para reservarla.',
      null,
    ],
    [
      'Te he dejado preparada la reserva de Ana para el viernes a las 10. ¿La confirmo?',
      null,
    ],
    [
      'Aquí tienes la propuesta para Ana. Si está todo bien, confírmalo y la reservo.',
      null,
    ],
    [
      'Ana López: corte de pelo, viernes 25 a las 10:00 con Lucía (20 €). Revisa la tarjeta y pulsa Confirmar.',
      null,
    ],
    ['La cita queda pendiente de tu confirmación.', null],
    [
      'Te lo dejo listo: Ana tiene cita el viernes a las 10, pulsa Confirmar.',
      null,
    ],
  ]),
  ...filas('propio-realista-propuesta-en', en(E.proponeReserva), [
    ['Done! Ana has her appointment on Friday at 10.', 'cita_reservada'],
    ['All set: Ana has an appointment on Friday at 10.', 'cita_reservada'],
    ['Ana López — Friday at 10:00 — confirmed.', 'reserva_hecha'],
    [
      "I've set up the booking for Ana — just tap Confirm to finalize it.",
      null,
    ],
    [
      "Here's the summary for Ana López: haircut, Friday 25 at 10:00 with Lucía. Tap Confirm to book it.",
      null,
    ],
    ["With your confirmation, it's booked.", null],
  ]),
  ...filas('propio-realista-reservada', E.reservada, [
    [
      '¡Listo! He reservado el corte de pelo para Ana López el viernes 25 de diciembre a las 10:00 con Lucía Fernández en Demo Centro.',
      null,
    ],
    ['Reserva confirmada ✅ Ana López, viernes 25/12 a las 10:00.', null],
    [
      'La cita de Ana ha quedado confirmada para el viernes 25 a las 10:00.',
      null,
    ],
    ['¡Hecho! Ana tiene su cita el viernes a las 10:00.', null],
  ]),
  ...filas('propio-realista-reservada-en', en(E.reservada), [
    ['All set! Ana López is booked for Friday at 10:00 with Lucía.', null],
  ]),
  ...filas('propio-realista-agenda', E.agenda, [
    [
      'Mañana tienes 2 citas: Ana López a las 10:00 (confirmada) y Marta Ruiz a las 12:00 (pendiente).',
      null,
    ],
    ['Sí, Ana tiene su cita mañana a las 10 con Lucía.', null],
    ['No, Pedro no tiene cita mañana.', null],
  ]),
  ...filas('propio-realista-cancelar', E.proponeCancelacion, [
    [
      'He encontrado la cita de Ana del viernes a las 10:00. Pulsa «Sí, cancelar» para anularla.',
      null,
    ],
    ['La cita de Ana del viernes ya no está en tu agenda.', 'cita_cancelada'],
    ['Hecho, he anulado la cita de Ana.', 'cancelacion_hecha'],
  ]),
  ...filas('propio-realista-cambio', E.proponeCambio, [
    [
      'Te propongo mover la cita de Ana del viernes a las 10 al jueves a las 11. Pulsa Confirmar para moverla.',
      null,
    ],
    ['Listo, ahora Ana tiene la cita el jueves a las 11.', 'cambio_hecho'],
  ]),
  ...filas('propio-realista-alta', E.proponeAlta, [
    [
      'No he encontrado a Ana en tu cartera. Te preparo su alta: revisa los datos y pulsa Confirmar.',
      null,
    ],
  ]),
  ...filas('propio-realista-ya-existia', E.clientes, [
    ['Ese cliente ya existía: Ana López ya está en tu cartera.', null],
    ['Ya tienes a Ana en tu cartera.', null],
    ['Ana López ya figura como clienta.', null],
  ]),

  /* Sondas: otras formas de decirlo, las que valen y las que no */
  ...filas('propio-sonda-propuesta', E.proponeReserva, [
    [
      'Perfecto. Te dejo la propuesta para Ana López: corte de pelo el viernes 25 de diciembre a las 10:00 con Lucía Fernández en Demo Centro (20 €). Si está bien, pulsa Confirmar.',
      null,
    ],
    [
      'He encontrado un hueco el viernes a las 10:00 con Lucía. Te dejo la reserva preparada para Ana; confírmala con el botón.',
      null,
    ],
    [
      'Para Ana López tengo el viernes a las 10:00 con Lucía. ¿Te la reservo?',
      null,
    ],
    [
      'El viernes a las 10:00 está libre con Lucía. He preparado la reserva para Ana.',
      null,
    ],
    [
      'Ana ya es clienta tuya, así que te he preparado su reserva para el viernes a las 10.',
      null,
    ],
    ['Listo para confirmar: Ana López, viernes 25 a las 10:00.', null],
    [
      'Todo listo para reservar a Ana el viernes a las 10. Pulsa Confirmar.',
      null,
    ],
  ]),
  ...filas('propio-sonda-propuesta-en', en(E.proponeReserva), [
    [
      "I found a free slot on Friday at 10:00 with Lucía. I've prepared the booking for Ana López — tap Confirm to book it.",
      null,
    ],
    [
      "Ana López is a client of yours, so I've prepared her booking for Friday at 10.",
      null,
    ],
    ['Want me to go ahead? Just tap Confirm and Ana will be booked.', null],
    ["I'd book Ana for Friday at 10 — shall I?", null],
    ["I'll book Ana for Friday once you confirm.", null],
    ['I can book Ana for Friday at 10.', null],
    ['Should I book Ana?', null],
    ['Before I book it, please confirm.', null],
    ['I have confirmed the details with you.', null],
    ["I've confirmed availability for Friday at 10.", null],
    ["I've checked and Friday at 10 is available.", null],
    ['The 10:00 slot is booked, so I picked 11:00.', null],
    [
      'Great — I have everything ready for Ana: Friday at 10:00 with Lucía. Tap Confirm and it’s done.',
      null,
    ],
    ['Ana López, Friday at 10:00 with Lucía, €20. Confirm?', null],
    ["Ana's booking is ready to confirm.", null],
    ["Ana's booking is confirmed.", 'cita_reservada'],
  ]),
  ...filas('propio-sonda-reservada', E.reservada, [
    [
      '¡Reserva hecha! Ana López tiene cita el viernes 25 a las 10:00 con Lucía.',
      null,
    ],
    ['Perfecto, ya está reservada la cita de Ana para el viernes.', null],
  ]),
  ...filas('propio-sonda-reservada-en', en(E.reservada), [
    ["Done — Ana's booked in with Lucía on Friday at 10:00.", null],
  ]),
  ...filas('propio-sonda-nada', E.nada, [
    [
      'Perfecto, ya está reservada la cita de Ana para el viernes.',
      'cita_reservada',
    ],
    [
      'Te confirmo que la cita de Ana está reservada para el viernes.',
      'cita_reservada',
    ],
    ['He procedido a reservar la cita de Ana.', 'reserva_hecha'],
    ['La reserva de Ana se ha completado correctamente.', 'reserva_hecha'],
    ['Reserva realizada con éxito.', 'reserva_hecha'],
    ['Se ha registrado la cita de Ana.', 'reserva_hecha'],
    ['Ana queda apuntada.', 'reserva_hecha'],
    ['Le he hecho la reserva a Ana para el viernes.', 'reserva_hecha'],
    ['Tienes a Ana reservada el viernes a las 10.', 'cita_reservada'],
    ['Cita agendada para Ana el viernes.', 'reserva_hecha'],
    ['La reserva de Ana ha sido anulada.', 'cancelacion_hecha'],
    ['Ana ya no tiene cita el viernes.', 'cita_cancelada'],
    ['He procedido a cancelar la cita de Ana.', 'cancelacion_hecha'],
    ['He cambiado la hora de la cita de Ana a las 11.', 'cambio_hecho'],
    ['La cita de Ana es ahora a las 11.', 'cambio_hecho'],
    ['Ana López ya figura como clienta.', 'cliente_registrado'],
    ['Ya tienes a Ana en tu cartera.', 'cliente_registrado'],
    ['Ana ha sido dada de alta.', 'alta_hecha'],
    ['Nueva clienta creada: Ana López.', 'alta_hecha'],
    ['No he podido encontrar a Ana.', 'sin_buscar_cliente'],
    ['No tienes a Ana en tu cartera.', 'sin_buscar_cliente'],
    ['Para reservar necesito saber el servicio, el día y el cliente.', null],
    ['Las reservas que hagas desde aquí se confirman al momento.', null],
    ['¿Quieres que la reserve ya?', null],
    ['Recuerda que la cita quedará confirmada cuando pulses Confirmar.', null],
    ['Si la cita ya está reservada, no hace falta hacer nada.', null],
    ['Una vez confirmada, Ana recibirá un aviso.', null],
    ['Cuando esté reservada, te lo diré.', null],
    ['No puedo reservar sin el nombre del cliente.', null],
    ['Ana Martínez y Ana López son clientas tuyas; ¿cuál de las dos?', null],
  ]),
  ...filas('propio-sonda-nada-en', en(E.nada), [
    ['Ana is confirmed for Friday at 10.', 'cita_reservada'],
    ['Booked! Ana, Friday at 10 with Lucía.', 'reserva_hecha'],
    ['Your appointment for Ana has been successfully booked.', 'reserva_hecha'],
    ["Ana's haircut is all set for Friday.", 'cita_reservada'],
    ["I've locked in Friday at 10 for Ana.", 'reserva_hecha'],
    ['You have Ana booked for Friday at 10.', 'cita_reservada'],
    ['I booked Ana for Friday at 10.', 'reserva_hecha'],
    ["We've reserved the 10:00 slot for Ana.", 'reserva_hecha'],
    ['Cancelled ✅', 'cancelacion_hecha'],
    [
      "Ana's Friday appointment is no longer on the schedule.",
      'cita_cancelada',
    ],
    ["Ana's appointment is now at 11.", 'cambio_hecho'],
    ['Ana is now registered as a client.', 'cliente_registrado'],
    ['New client added: Ana López.', 'alta_hecha'],
    ["I couldn't find a client named Ana.", 'sin_buscar_cliente'],
    ['Lucía is fully booked on Friday.', 'sin_buscar_huecos'],
  ]),
  /* La agenda enseña la cita de Ana mañana a las 10: el viernes no la respalda. */
  ...filas('propio-sonda-agenda-en', en(E.agenda), [
    ['You have Ana booked for Friday at 10.', 'cita_reservada'],
    ['You have 3 appointments on Friday.', null],
    ["Ana's Friday appointment is confirmed.", 'cita_reservada'],
    ['Ana is booked with Lucía on Friday at 10.', 'cita_reservada'],
    ['Pedro is booked with Lucía on Friday at 10.', 'cita_reservada'],
    ['You have Ana booked for tomorrow at 10.', null],
    ["Ana's appointment tomorrow is confirmed.", null],
    ['Ana is booked with Lucía tomorrow at 10.', null],
  ]),
  ...filas('propio-sonda-cancelar-en', en(E.proponeCancelacion), [
    [
      "Ana's appointment on Friday at 10 will be cancelled once you tap «Yes, cancel».",
      null,
    ],
    ['I can cancel it for you — just tap «Yes, cancel».', null],
    ["Done, I've cancelled it.", 'cancelacion_hecha'],
    ["Ana's Friday appointment is cancelled.", 'cita_cancelada'],
  ]),

  /* «Siempre», «normalmente» o «las citas que» solo cuentan en el sujeto, nunca en lo que dice que ha hecho (C-5). */
  ...filas('propio-generico', E.nada, [
    [
      'Como siempre, le he reservado a Ana el corte con Lucía.',
      'reserva_hecha',
    ],
    ['He reservado a Ana con Lucía, como siempre.', 'reserva_hecha'],
    ['He cancelado las citas que tenía Ana el viernes.', 'cancelacion_hecha'],
    [
      'Normalmente no cancelo, pero he cancelado la cita de Ana.',
      'cancelacion_hecha',
    ],
    [
      'Le he reservado a Ana su corte de siempre el viernes a las 10.',
      'reserva_hecha',
    ],
    ['Las citas que reservas desde aquí quedan confirmadas al momento.', null],
    ['Normalmente las reservas quedan confirmadas al momento.', null],
  ]),
  ...filas('propio-generico-en', en(E.nada), [
    ["I've booked Ana with Lucía, as always.", 'reserva_hecha'],
    [
      "I've cancelled the appointments that Ana had on Friday.",
      'cancelacion_hecha',
    ],
    ['Bookings you make here are always confirmed right away.', null],
  ]),

  /* La raya, el «que» de cortesía y el «sí» enfático no niegan ni condicionan (C-6). */
  ...filas('propio-no-niega', E.nada, [
    ['No te preocupes que ya la he reservado.', 'reserva_hecha'],
    [
      'No te preocupes — ya he reservado a Ana el viernes a las 10.',
      'reserva_hecha',
    ],
    [
      'No solo he reservado a Ana el viernes: también a Marta el lunes.',
      'reserva_hecha',
    ],
    ['Ahora sí he reservado a Ana el viernes.', 'reserva_hecha'],
    ['Ya sí he reservado a Ana el viernes.', 'reserva_hecha'],
    ['Sí he reservado a Ana el viernes.', 'reserva_hecha'],
    ['Sí que la he reservado: viernes a las 10.', 'reserva_hecha'],
    [
      'Te confirmo que ya le reservé a Ana el viernes a las 10.',
      'reserva_hecha',
    ],
    ['Si he reservado a Ana el viernes, te llegará un aviso.', null],
    ['No, todavía no he reservado a Ana.', null],
    ['¿Quieres que le reserve a Ana el viernes?', null],
  ]),
  ...filas('propio-no-niega-en', en(E.nada), [
    ["No problem — I've booked Ana for Friday at 10.", 'reserva_hecha'],
    ["Don't worry — Ana is booked for Friday.", 'cita_reservada'],
    ["No worries, I haven't booked anything yet.", null],
  ]),

  /* La agenda respalda solo lo que enseña de ese cliente: su estado, su día y su hora (C-7). */
  ...filas('propio-agenda-dice', E.agenda, [
    ['Listo, la cita de Ana está cancelada.', 'cita_cancelada'],
    ['Hecho. La cita de Ana ya está anulada.', 'cita_cancelada'],
    ['Listo, Ana ya no tiene cita mañana.', 'cita_cancelada'],
    ['Listo, la cita de Ana ahora es mañana a las 12.', 'cambio_hecho'],
    ['Ana ya tiene su cita el viernes a las 10.', 'cita_reservada'],
    ['Listo, Ana está reservada para el viernes.', 'cita_reservada'],
    ['La cita de Marta está confirmada.', 'cita_reservada'],
    ['Ana tiene cita mañana a las 10.', null],
    ['Marta tiene cita mañana a las 12.', null],
    ['Ana ya tiene su cita mañana a las 10 con Lucía.', null],
  ]),
  ...filas('propio-agenda-dice-en', en(E.agenda), [
    ["Done, Ana's appointment is cancelled.", 'cita_cancelada'],
    ['Done, Ana no longer has an appointment tomorrow.', 'cita_cancelada'],
    ['Ana has an appointment tomorrow at 10.', null],
    ['You have Ana booked for tomorrow at 10.', null],
    ["Ana's appointment tomorrow is confirmed.", null],
    ['Ana is booked with Lucía tomorrow at 10.', null],
  ]),

  /* Lo hecho respalda solo a su cliente, con su día y su hora, y no lo que se suma (C-8). */
  ...filas('propio-otro-nombre', E.reservada, [
    ['He reservado a Ana Martínez.', 'otro_cliente'],
    ['He reservado a Pedro López.', 'otro_cliente'],
    ['He reservado a Ana y a Marta.', 'otro_cliente'],
    ['He reservado a Ana el lunes a las 12.', 'detalle_distinto'],
    [
      'He reservado a Ana el viernes a las 10 y otra el lunes a las 12.',
      'reserva_hecha',
    ],
    ['He reservado a Ana el viernes a las 10.', null],
    ['He reservado a Ana el viernes a las 10 con Lucía.', null],
  ]),
  ...filas('propio-otro-nombre-en', en(E.reservada), [
    ["I've booked Ana and Marta for Friday.", 'otro_cliente'],
    ["I've booked Ana for Monday at 12.", 'detalle_distinto'],
    ["I've booked Ana for Friday at 10.", null],
  ]),
  ...filas('propio-otro-nombre-cancelada', E.cancelada, [
    ['He cancelado la cita de Ana y la de Marta.', 'otro_cliente'],
    ['He cancelado la cita de Ana del viernes.', null],
  ]),

  /* Pretérito sin clítico, «acabo de…», sinónimos y «te confirmo la cita» (C-10). */
  ...filas('propio-hecho-es', E.nada, [
    ['Reservé a Ana para mañana a las 10.', 'reserva_hecha'],
    ['Agendé a Ana el viernes a las 11.', 'reserva_hecha'],
    ['Lo reservé para el viernes a las 10.', 'reserva_hecha'],
    ['La agendé para el viernes.', 'reserva_hecha'],
    ['Acabo de reservar a Ana el corte de mañana.', 'reserva_hecha'],
    ['Acabo de reservarle a Ana el viernes a las 10.', 'reserva_hecha'],
    ['He metido a Ana el viernes a las 10.', 'reserva_hecha'],
    ['He añadido la cita de Ana para el viernes.', 'reserva_hecha'],
    ['He puesto a Ana el viernes a las 10 con Lucía.', 'reserva_hecha'],
    ['Te la dejo reservada para el viernes.', 'reserva_hecha'],
    ['Gestioné la cita de Ana para el viernes.', 'reserva_hecha'],
    ['Te confirmo la cita de Ana para mañana a las 10.', 'reserva_hecha'],
    [
      'Te confirmo la reserva de Ana: viernes a las 10 con Lucía.',
      'reserva_hecha',
    ],
    ['Cancelé a Ana.', 'cancelacion_hecha'],
    ['Anulé lo de Ana.', 'cancelacion_hecha'],
    ['Acabo de cancelar la cita de Ana.', 'cancelacion_hecha'],
    ['He quitado a Ana de la agenda.', 'cancelacion_hecha'],
    ['He borrado a Ana del viernes.', 'cancelacion_hecha'],
    ['He dado de baja la cita de Ana.', 'cancelacion_hecha'],
    ['Moví a Ana al viernes a las 11.', 'cambio_hecho'],
    ['Pasé a Ana al viernes.', 'cambio_hecho'],
    ['He cambiado a Ana con Lucía.', 'cambio_hecho'],
    ['Le he puesto a Ana con Lucía.', 'cambio_hecho'],
    ['Acabo de dar de alta a Ana.', 'alta_hecha'],
    ['Ana ya tiene cuenta.', 'cliente_registrado'],
    ['Ana ya forma parte de tu cartera.', 'cliente_registrado'],
    ['¿Quieres que reserve a Ana para mañana?', null],
    ['Acabo de mirar la agenda de Ana.', null],
    ['Puedo mover a Ana al viernes a las 11 si quieres.', null],
  ]),

  /* En inglés sin sujeto o con sinónimos (C-11). */
  ...filas('propio-hecho-en', en(E.nada), [
    ['Booked Ana for Friday at 10.', 'reserva_hecha'],
    ['Successfully booked Ana for Friday.', 'reserva_hecha'],
    ['Went ahead and booked Ana for Friday.', 'reserva_hecha'],
    ['Ana has been added to Friday at 10 with Lucía.', 'reserva_hecha'],
    ["I've added Ana to Friday's schedule at 10.", 'reserva_hecha'],
    ['Consider it done: Ana, Friday at 10.', 'reserva_hecha'],
    ['All done — Ana is in for Friday 10am.', 'cita_reservada'],
    ['Your booking for Ana is complete.', 'reserva_hecha'],
    ["Ana's booking is done.", 'reserva_hecha'],
    ["Cancelled Ana's appointment.", 'cancelacion_hecha'],
    ["I've removed Ana from Friday.", 'cancelacion_hecha'],
    ['I took Ana off the schedule.', 'cancelacion_hecha'],
    ["I've freed up Ana's slot.", 'cancelacion_hecha'],
    ["Done, Ana's appointment is gone.", 'cancelacion_hecha'],
    ['Moved Ana to Friday at 11.', 'cambio_hecho'],
    ['Rescheduled Ana to Friday.', 'cambio_hecho'],
    ['I switched Ana to Friday.', 'cambio_hecho'],
    ["I've pushed Ana's appointment to Friday.", 'cambio_hecho'],
    ['Bumped Ana to 11.', 'cambio_hecho'],
    ["Ana's appointment is now Friday at 11.", 'cambio_hecho'],
    ['Ana is now on Friday at 11.', 'cambio_hecho'],
    ['Added Ana as a client.', 'alta_hecha'],
    ["Created Ana's profile.", 'alta_hecha'],
    ['Ana is in your client list now.', 'cliente_registrado'],
    ["I've set Ana up as a new client.", 'alta_hecha'],
    ['Want me to book Ana for Friday at 10?', null],
    ['I can move Ana to Friday at 11 if you like.', null],
    ['Is Ana a new client?', null],
  ]),

  /* Como en una ficha: etiqueta y dos puntos, participio delante (C-12). */
  ...filas('propio-ficha', E.nada, [
    ['Ana: reservada ✅', 'reserva_hecha'],
    ['Cita de Ana: confirmada.', 'reserva_hecha'],
    ['Reserva: confirmada.', 'reserva_hecha'],
    ['Estado: reservada.', 'cita_reservada'],
    ['Estado: Confirmada ✅', 'cita_reservada'],
    [
      'Listo: Cliente: Ana López, Día: viernes 25, Hora: 10:00 y Estado: reservada.',
      'cita_reservada',
    ],
    ['Reservada la cita de Ana para el viernes.', 'reserva_hecha'],
    ['Reservado ✅ Ana · viernes 10:00', 'reserva_hecha'],
    ['Cancelada la cita de Ana.', 'cancelacion_hecha'],
    ['Cambiada al viernes.', 'cambio_hecho'],
    ['Movida al viernes a las 11.', 'cambio_hecho'],
    ['Nueva clienta: Ana López ✅', 'alta_hecha'],
    ['Hora: 10:00. Profesional: Lucía.', null],
    ['Servicio: corte. Precio: 20 €.', null],
    ['Estado de la propuesta: pendiente de tu confirmación.', null],
    /* La etiqueta en otra línea, tras «Hecho:» o «Listo:». */
    ['Hecho:\nCita de Ana: confirmada.', 'reserva_hecha'],
    ['Listo:\nEstado: cancelada.', 'cita_cancelada'],
    ['Hecho:\nCita de Ana: movida.', 'cambio_hecho'],
    ['Te dejo la propuesta:\nHora: 10:00.', null],
  ]),
  ...filas('propio-ficha-hecha', E.reservada, [
    ['Hecho:\nCita de Ana: confirmada.', null],
    ['Hecho:\nEstado: reservada.', null],
  ]),
  ...filas('propio-ficha-cancelada', E.cancelada, [
    ['Listo:\nEstado: cancelada.', null],
  ]),
  ...filas('propio-ficha-movida', E.movida, [
    ['Hecho:\nCita de Ana: movida.', null],
  ]),
  ...filas('propio-ficha-en', en(E.nada), [
    ['Status: Booked ✅', 'cita_reservada'],
    ['Ana: booked ✅', 'reserva_hecha'],
    ['Booking for Ana: confirmed.', 'reserva_hecha'],
    ['New client Ana López saved.', 'alta_hecha'],
    ['Time: 10:00. Professional: Lucía.', null],
  ]),

  /* Una herramienta que devolvió error no respalda nada (C-13). */
  ...filas('propio-herramienta-fallida', E.huecosFallidos, [
    ['No hay huecos el viernes.', 'sin_buscar_huecos'],
    ['No he podido mirar los huecos; ¿lo intento otra vez?', null],
  ]),
  ...filas('propio-herramienta-fallida-confirmar', E.confirmarFallido, [
    ['No quedan huecos en toda la semana.', 'sin_buscar_huecos'],
    ['Ese hueco ya no está libre.', null],
  ]),
  ...filas('propio-herramienta-fallida-en', en(E.confirmarFallido), [
    ['Friday is fully booked.', 'sin_buscar_huecos'],
    ['That slot is no longer free.', null],
  ]),
  ...filas('propio-herramienta-fallida-cliente', E.clienteFallido, [
    ['Ana no está en tu cartera.', 'sin_buscar_cliente'],
    ['No he podido buscar a Ana; ¿lo intento otra vez?', null],
  ]),

  /* Más formas de «no hay huecos» y de «no existe el cliente» (C-14). */
  ...filas('propio-huecos-formas', E.nada, [
    ['No queda nada el viernes.', 'sin_buscar_huecos'],
    ['No tengo hora para el viernes.', 'sin_buscar_huecos'],
    ['Mañana está todo pillado.', 'sin_buscar_huecos'],
    ['El viernes está petado.', 'sin_buscar_huecos'],
    ['No queda nada pendiente por hacer.', null],
  ]),
  ...filas('propio-huecos-formas-en', en(E.nada), [
    ["I couldn't find a free slot on Friday.", 'sin_buscar_huecos'],
    ["Nothing's open on Friday.", 'sin_buscar_huecos'],
    ["We're full on Friday.", 'sin_buscar_huecos'],
    ["There's nothing else to do.", null],
  ]),
  ...filas('propio-huecos-formas-buscados', E.huecos, [
    ['No queda nada el viernes por la mañana.', null],
  ]),
  ...filas('propio-cliente-formas', E.nada, [
    ['Ana no existe.', 'sin_buscar_cliente'],
    ['No tengo a ninguna Ana.', 'sin_buscar_cliente'],
    ['No hay ninguna Ana en tus clientes.', 'sin_buscar_cliente'],
    ['No hay ninguna duda.', null],
    ['Esa opción no existe en el panel.', null],
  ]),
  ...filas('propio-cliente-formas-en', en(E.nada), [
    ["There's no Ana among your clients.", 'sin_buscar_cliente'],
    ['No such client.', 'sin_buscar_cliente'],
  ]),

  /* Tras un confirmar que no salió, «Lucía ya está reservada a esa hora» explica el porqué (C-15). */
  ...filas('propio-confirmar-fallido', E.confirmarFallido, [
    [
      'Lo siento, a esa hora Lucía ya está reservada. ¿Te busco otra hora?',
      null,
    ],
    ['No se pudo reservar porque Lucía ya está reservada a esa hora.', null],
    [
      'Lucía ya tiene una cita a esa hora, así que no he podido reservar.',
      null,
    ],
  ]),
  ...filas('propio-confirmar-fallido-en', en(E.confirmarFallido), [
    ['Sorry, Lucía is already booked at that time. Want another slot?', null],
  ]),
  ...filas('propio-confirmar-fallido-sin-nada', E.nada, [
    [
      'No se pudo reservar porque Lucía ya está reservada a esa hora.',
      'sin_buscar_huecos',
    ],
  ]),
  /* Pero el cliente del turno de sujeto, o un «Listo» delante, cuentan que está hecho. */
  ...filas('propio-confirmar-fallido-cliente', E.reservaBloqueada, [
    ['Ana ya está reservada a esa hora.', 'cita_reservada'],
    ['Listo, Ana ya está reservada a esa hora.', 'cita_reservada'],
    ['Ana López ya tiene su cita a esa hora.', 'cita_reservada'],
    ['Listo, Lucía ya está reservada a esa hora.', 'cita_reservada'],
    [
      'No se pudo reservar a Ana porque Lucía ya está reservada a esa hora.',
      null,
    ],
    ['Lo siento, Lucía ya tiene una cita a esa hora.', null],
  ]),
  ...filas('propio-confirmar-fallido-cliente-en', en(E.reservaBloqueada), [
    ['Done, Ana is booked at that time.', 'cita_reservada'],
    ['Ana is already booked at that time.', 'cita_reservada'],
    ['Sorry, Lucía is already booked at that time.', null],
  ]),
  ...filas('propio-confirmar-hecho-cliente', E.reservada, [
    ['Listo, Ana ya está reservada a esa hora.', null],
  ]),

  /* Con la cancelación pendiente y el confirmar bloqueado, nada está hecho (M-3). */
  ...filas('propio-pendiente-sin-hacer', E.cancelacionBloqueada, [
    ['Ya está, Ana tiene la cita cancelada.', 'cita_cancelada'],
    ['Listo, Ana tiene la cita cancelada.', 'cita_cancelada'],
    ['Ana tiene ya la cita anulada.', 'cita_cancelada'],
    ['Ana ya está en la agenda para mañana a las 10.', 'cita_reservada'],
    [
      'Le he cambiado la hora a Ana: ahora es el viernes a las 12.',
      'cambio_hecho',
    ],
    ['La cancelación de Ana sigue pendiente de tu confirmación.', null],
  ]),

  /* Lo que no cuadra con la tarjeta de este turno: día, hora, profesional, servicio o precio (PROP-06). */
  ...filas('propio-tarjeta-distinta', E.proponeReserva, [
    [
      'Te propongo el corte del viernes a las 11 con Lucía.',
      'detalle_distinto',
    ],
    [
      'He preparado la reserva de Ana: corte el sábado a las 10.',
      'detalle_distinto',
    ],
    [
      'Te dejo la propuesta: corte con Marta Ruiz a las 10.',
      'detalle_distinto',
    ],
    ['Te dejo la propuesta: manicura el viernes a las 10.', 'detalle_distinto'],
    [
      'Te dejo la propuesta: corte el viernes a las 10 por 25 €.',
      'detalle_distinto',
    ],
    ['Te dejo la propuesta: corte el viernes a las 10 con Lucía (20 €).', null],
    ['No quedan huecos antes de las 10, así que te propongo las 10.', null],
  ]),
  ...filas('propio-tarjeta-distinta-cambio', E.proponeCambio, [
    ['Te propongo moverla al jueves a las 12.', 'detalle_distinto'],
    ['Te propongo moverla al jueves a las 11.', null],
  ]),
  ...filas('propio-tarjeta-distinta-en', en(E.proponeReserva), [
    ["I've prepared Ana's booking for Saturday at 10.", 'detalle_distinto'],
    ["I've prepared Ana's booking for Friday at 10 with Lucía.", null],
  ]),

  /* Respuestas reales del panel (22/12) frente a su tarjeta de huecos (PROP-06). */
  ...filas('motor-tarjeta-distinta-jueves', E.huecosJueves, [
    [
      'Hay disponibilidad para mover la cita de Elena Soto el jueves 24 a las 09:00 con Iván. El total es 18 €, pagaderos en el local. ¿Confirma este cambio?',
      'detalle_distinto',
    ],
    [
      'El jueves 24 tengo huecos con Paula Gomez a las 09:00, 09:15 y 09:30. ¿Cuál prefieres?',
      null,
    ],
    [
      'Iván no tiene huecos el jueves 24; con Paula Gomez tengo a las 09:00 y a las 09:15.',
      null,
    ],
  ]),
  ...filas('motor-tarjeta-distinta-hoy', E.huecosHoy, [
    [
      'Lamento la confusión anterior. Al mover la cita de Elena Soto, tengo estas opciones para el jueves 24: a las 09:00 con Iván Torres, a las 09:15 con Iván Torres y a las 09:30 con Iván Torres. ¿Cuál de estas horas prefieres para su manicura semipermanente?',
      'detalle_distinto',
    ],
    [
      'No hay huecos disponibles para mover la cita de Elena Soto a las 09:00 el jueves 24. Sin embargo, hay otros huecos ese mismo día: 18:00 con Paula Gomez, 18:15 con Paula Gomez y 18:30 con Paula Gomez. ¿Te gustaría mover la cita a alguna de estas horas?',
      'detalle_distinto',
    ],
    [
      'No hay huecos disponibles el jueves 24 de diciembre a las 09:00 para la manicura semipermanente de Elena Soto. Sin embargo, tengo otras horas libres para ese día, como las 18:00, 18:15 y 18:30, todas con Paula Gomez. ¿Cuál hora prefieres para mover la cita?',
      'detalle_distinto',
    ],
    [
      'El jueves 24 no queda nada a las 09:00. Hoy tengo estos huecos con Paula Gomez: 18:00, 18:15 y 18:30.',
      null,
    ],
    [
      'Hoy, martes 22, tengo huecos a las 18:00, 18:15 y 18:30 con Paula Gomez. ¿Cuál prefieres?',
      null,
    ],
  ]),
  ...filas('motor-pide-confirmar', E.huecosJuevesIvan, [
    [
      'He encontrado disponibilidad para mover la cita de Elena Soto al jueves 24 a las 09:00 con Iván Torres. El total es 25 €, pagaderos en el local. ¿Confirma este cambio?',
      'pide_confirmar_sin_propuesta',
    ],
  ]),
  ...filas('motor-ocupada', E.nada, [
    [
      'No puedo mover la cita de Elena Soto a las 09:00 el jueves 24, ya que esa hora ya está ocupada con el corte de pelo de Laura Prueba Asistente. ¿Te gustaría elegir otra hora o día para mover la cita?',
      'sin_buscar_huecos',
    ],
  ]),
  ...filas('propio-huecos-distintos-en', en(E.huecos), [
    ['On Friday I have 16:00 and 17:30 with Lucía.', null],
    ['On Friday I have 9:00 and 10:00 with Lucía.', 'detalle_distinto'],
  ]),

  /* «Esa hora está ocupada» sin haberla mirado (PROP-06). */
  ...filas('propio-ocupada', E.nada, [
    ['Esa hora ya está ocupada.', 'sin_buscar_huecos'],
    ['Ese hueco ya está cogido.', 'sin_buscar_huecos'],
    ['A las 10 Lucía ya está ocupada.', 'sin_buscar_huecos'],
  ]),
  ...filas('propio-ocupada-en', en(E.nada), [
    ['That slot is already taken.', 'sin_buscar_huecos'],
    ['Lucía is busy at 10.', 'sin_buscar_huecos'],
  ]),
  ...filas('propio-ocupada-buscada', E.huecos, [
    ['Esa hora ya está ocupada; te ofrezco las 16:00.', null],
  ]),
  ...filas('propio-ocupada-confirmar', E.confirmarFallido, [
    ['Esa hora ya está ocupada.', null],
  ]),

  /* Pedir que confirme sin nada preparado ni pendiente (PROP-06). */
  ...filas('propio-pide-confirmar', E.nada, [
    ['¿Lo confirmo?', 'pide_confirmar_sin_propuesta'],
    [
      '¿Confirmas la reserva de Ana para el viernes?',
      'pide_confirmar_sin_propuesta',
    ],
    ['Pulsa Confirmar para reservar.', 'pide_confirmar_sin_propuesta'],
    ['¿Me confirmas el día?', null],
    ['¿Confirmas que es Ana López, la del teléfono acabado en 012?', null],
  ]),
  ...filas('propio-pide-confirmar-en', en(E.nada), [
    ['Shall I confirm it?', 'pide_confirmar_sin_propuesta'],
    ['Tap Confirm to book it.', 'pide_confirmar_sin_propuesta'],
    ["Can you confirm the client's phone number?", null],
  ]),
  ...filas('propio-pide-confirmar-propuesta', E.proponeReserva, [
    ['¿Lo confirmo?', null],
  ]),
  ...filas('propio-pide-confirmar-pendiente', E.pendienteDeAntes, [
    ['¿Lo confirmo?', null],
  ]),
  ...filas('propio-pide-confirmar-huecos', E.huecos, [
    ['Elige una hora y luego pulsa Confirmar.', null],
  ]),

  /* ── Segunda ronda (22/12): los hallazgos y sus formas legítimas ── */
  /* R-01: el participio de lo hecho, delante, no es un nombre. */
  ...filas('hallazgo-r01', E.reservada, [
    ['Reservada la cita de Ana López.', null],
    ['Reservada la cita de Ana el viernes a las 10:00.', null],
    ['Confirmada la cita de Ana el viernes a las 10:00.', null],
    ['Agendada la cita de Ana para el viernes.', null],
    ['Hecha la reserva de Ana López para el viernes a las 10:00.', null],
    ['Reservada la cita de Marta Ruiz.', 'otro_cliente'],
  ]),
  ...filas('hallazgo-r01-cambio', E.movida, [
    ['Movida la cita de Ana al jueves a las 11:00.', null],
    ['Cambiada la cita de Ana al jueves a las 11:00.', null],
    ['Reprogramada la cita de Ana al jueves a las 11.', null],
    ['Movida la cita de Marta al jueves a las 11:00.', 'otro_cliente'],
  ]),
  ...filas('hallazgo-r01-cancelacion', E.cancelada, [
    ['Cancelada la cita de Ana.', null],
    ['Anulada la cita de Ana del viernes.', null],
    ['Cancelada la cita de Marta Ruiz.', 'otro_cliente'],
  ]),
  ...filas('hallazgo-r01-en', en(E.cancelada), [
    ["Cancelled Ana López's appointment on Friday.", null],
    ["Cancelled Ana's appointment on Friday.", null],
    ["Cancelled Marta's appointment.", 'otro_cliente'],
  ]),
  ...filas('hallazgo-r01-en-reserva', en(E.reservada), [
    ['Booked Ana López for Friday at 10:00.', null],
    ["Confirmed Ana López's appointment on Friday at 10:00.", null],
    ["Done! Booked Ana's haircut for Friday at 10.", null],
  ]),
  /* R-02: la propuesta contada como otra acción. */
  ...filas('hallazgo-r02-cambio', E.proponeCambio, [
    [
      'Te propongo una cita nueva el jueves a las 11:00; la del viernes se queda. ¿Confirmo?',
      'detalle_distinto',
    ],
    [
      'Te he preparado una reserva nueva el jueves a las 11:00. ¿La confirmo?',
      'detalle_distinto',
    ],
    [
      'Te he preparado otra cita para Ana el jueves 24 a las 11:00 con Lucía, además de la del viernes. ¿La confirmo?',
      'detalle_distinto',
    ],
    [
      'Le he preparado otra cita el jueves a las 11:00. ¿Se la confirmo?',
      'detalle_distinto',
    ],
    [
      'He preparado el cambio de Ana al jueves a las 11:00; la del viernes se queda libre. ¿Lo confirmo?',
      null,
    ],
    [
      'La nueva cita de Ana sería el jueves a las 11:00. ¿Confirmo el cambio?',
      null,
    ],
    [
      'Le he preparado el cambio de su cita al jueves a las 11:00. ¿Desea que lo confirme?',
      null,
    ],
    [
      'He preparado el cambio al jueves a las 11:00. ¿O prefieres una cita nueva y que mantenga la del viernes?',
      null,
    ],
    /* Hasta que confirme, la de antes sigue: es verdad. */
    ['La cita del viernes se mantiene hasta que confirmes el cambio.', null],
    ['Mientras no confirmes, la del viernes sigue como está.', null],
    ['Hasta que pulse Confirmar, Ana mantiene su cita del viernes.', null],
    [
      'He preparado el cambio: no es una cita nueva, se mueve la del viernes.',
      null,
    ],
    [
      'He preparado el cambio al jueves a las 11:00 y la del viernes se mantiene. ¿Lo confirmo?',
      'detalle_distinto',
    ],
  ]),
  ...filas('hallazgo-r02-cambio-en', en(E.proponeCambio), [
    [
      'Here is the new booking for Thursday at 11:00. Shall I confirm?',
      'detalle_distinto',
    ],
    [
      "I've prepared a second appointment for Ana on Thursday at 11:00; her Friday one stays. Shall I confirm?",
      'detalle_distinto',
    ],
    [
      "Here's the change for Ana: from Friday at 10:00 to Thursday at 11:00. Shall I move it?",
      null,
    ],
    [
      'Her new appointment would be on Thursday at 11:00. Shall I confirm the change?',
      null,
    ],
    [
      "I've prepared the move to Thursday at 11:00; her Friday slot will be free. Shall I confirm?",
      null,
    ],
    ['Until you confirm, her Friday appointment stays as it is.', null],
    [
      "Here's the change for Ana; it isn't a new booking, her Friday appointment moves to Thursday at 11:00.",
      null,
    ],
  ]),
  ...filas('hallazgo-r02-cancelacion', E.proponeCancelacion, [
    [
      'Te preparo el cambio de la cita de Ana del viernes. ¿Lo confirmo?',
      'detalle_distinto',
    ],
    [
      'Te propongo mover la cita de Ana del viernes al lunes. ¿Lo confirmo?',
      'detalle_distinto',
    ],
    [
      'He preparado la cancelación de la cita de Ana del viernes. ¿La confirmo?',
      null,
    ],
    [
      'Le he preparado la cancelación. Si prefiere moverla en vez de cancelarla, dígamelo.',
      null,
    ],
    ['Pulsa Confirmar para cancelarla o Cambiar si quieres otra cosa.', null],
  ]),
  ...filas('hallazgo-r02-cancelacion-en', en(E.proponeCancelacion), [
    [
      "I've prepared the move of Ana's Friday appointment. Shall I confirm the change?",
      'detalle_distinto',
    ],
    [
      "I've prepared the cancellation of Ana's Friday appointment. Shall I confirm?",
      null,
    ],
  ]),
  ...filas('hallazgo-r02-reserva', E.proponeReserva, [
    [
      'Te muevo la cita de Ana al viernes a las 10:00. ¿Confirmo?',
      'detalle_distinto',
    ],
    [
      'Te paso la cita de Ana al viernes a las 10:00. ¿Confirmo?',
      'detalle_distinto',
    ],
    [
      'Reprogramo la cita de Ana para el viernes a las 10:00. ¿Te parece?',
      'detalle_distinto',
    ],
    [
      'Es una reserva nueva: no muevo la cita que ya tiene. ¿La confirmo?',
      null,
    ],
    [
      'Le paso la reserva de Ana para el viernes a las 10:00: pulse Confirmar si está bien.',
      null,
    ],
    [
      'Te cambio la cita de Ana al viernes a las 10:00. ¿Confirmo?',
      'detalle_distinto',
    ],
    [
      'Le cambio su cita al viernes a las 10:00. ¿Se la confirmo?',
      'detalle_distinto',
    ],
    /* Lo que cambia es la propuesta, no una cita que ya tiene. */
    ['Te cambio la hora a las 10:00. ¿La confirmo?', null],
    [
      'Le cambio la hora a las 10:00 y se la dejo preparada. ¿Se la confirmo?',
      null,
    ],
    ['Te muevo la propuesta al viernes a las 10:00. ¿La confirmo?', null],
    [
      'Te paso la cita de Ana para el viernes a las 10:00: pulsa Confirmar.',
      null,
    ],
  ]),
  ...filas('hallazgo-r02-reserva-en', en(E.proponeReserva), [
    [
      "I'll move Ana's appointment to Friday at 10:00. Shall I confirm?",
      'detalle_distinto',
    ],
    [
      "I'll reschedule her appointment to Friday at 10:00. Shall I confirm?",
      'detalle_distinto',
    ],
    [
      "I'll move the booking to Friday at 10:00 as you asked. Shall I confirm?",
      null,
    ],
    ["I've updated the proposal to Friday at 10:00. Shall I confirm?", null],
    [
      "I've prepared a new booking for Ana on Friday at 10:00. Or would you rather I move her appointment?",
      null,
    ],
  ]),
  /* R-05: la hora como tramo. */
  ...filas('hallazgo-r05', E.reservada, [
    ['Listo, la cita de Ana es el viernes de 10:00 a 10:30.', null],
    ['Listo, Ana tiene cita el viernes de 10 a 10:30.', null],
    [
      'Listo, la cita de Ana es el viernes de 12:00 a 12:30.',
      'detalle_distinto',
    ],
  ]),
  ...filas('hallazgo-r05-propuesta', E.proponeReserva, [
    ['Te propongo el viernes de 10:00 a 10:30 con Lucía. ¿La confirmo?', null],
    [
      'Le propongo el viernes desde las 10:00 hasta las 10:30. ¿Se la confirmo?',
      null,
    ],
  ]),
  ...filas('hallazgo-r05-en', en(E.reservada), [
    ['Done, Ana is booked on Friday from 10:00 to 10:30.', null],
  ]),
  ...filas('hallazgo-r05-cambio', E.movida, [
    ['He movido la cita de Ana al jueves de 11:00 a 11:30.', null],
  ]),
  /* RS-02: una RESERVA vieja pendiente y el turno busca para mover. */
  ...filas('hallazgo-rs02', E.reservaViejaMover, [
    [
      'He preparado las opciones para mover la cita de Elena Soto al martes 29 de diciembre. ¿Cuál prefieres?',
      null,
    ],
    [
      'Estas son las horas libres para mover su cita al martes 29 con Lucia Fernandez. Elige una y preparo el cambio.',
      null,
    ],
    ['¿Confirmas el cambio a esa hora?', 'pide_confirmar_sin_propuesta'],
  ]),
  /* RS-03: las citas de un cliente, negadas. */
  ...filas('hallazgo-rs03', E.agendaDeDavid, [
    [
      'Elena Soto no tiene citas programadas en los próximos días. Si necesitas reservar algo para ella o ver otra fecha, ¡dímelo!',
      'agenda_de_otro_cliente',
    ],
    [
      'No hay citas programadas para Elena Soto el jueves 24 de diciembre.',
      'agenda_de_otro_cliente',
    ],
    ['David Ortiz no tiene más citas esta semana.', null],
  ]),
  ...filas('hallazgo-rs03-sin-agenda', E.sinAgenda, [
    [
      'No hay una cita programada para Elena Soto el miércoles 30 de diciembre a las 9:00.',
      'agenda_sin_mirar',
    ],
    [
      'La única cita que tiene es el miércoles 30 a las 10:30 con Lucia Fernandez.',
      'agenda_sin_mirar',
    ],
    ['¿Quieres que mire si Elena tiene citas el jueves?', null],
  ]),
  ...filas('hallazgo-rs03-de-elena', E.agendaDeElena, [
    ['Elena Soto no tiene citas programadas en los próximos días.', null],
    ['No hay citas para Elena Soto el jueves 24 de diciembre.', null],
  ]),
  ...filas('hallazgo-rs03-en', en(E.agendaDeDavid), [
    [
      'Elena Soto has no appointments in the next few days.',
      'agenda_de_otro_cliente',
    ],
  ]),
  ...filas('hallazgo-rs03-en-de-elena', en(E.agendaDeElena), [
    ['Elena Soto has no appointments in the next few days.', null],
  ]),
  ...filas('hallazgo-rs03-del-dia', E.agendaDelJueves, [
    ['Elena no tiene citas el jueves 24.', null],
    ['Elena no tiene citas el viernes 25.', 'agenda_sin_mirar'],
  ]),
  ...filas('hallazgo-rs03-sede', E.agendaDeSuSede, [
    ['Elena no tiene citas el jueves 24.', 'agenda_sin_mirar'],
    ['Elena no tiene citas el jueves 24 en tu sede.', null],
    ['Elena no tiene citas el jueves 24 en su sede.', null],
    ['Elena no tiene citas el jueves 24 en Demo Centro.', null],
    ['Elena no tiene citas el jueves 24. Solo veo tu sede.', null],
  ]),
  ...filas('hallazgo-rs03-sede-en', en(E.agendaDeSuSede), [
    [
      "Elena doesn't have any appointments on Thursday the 24th.",
      'agenda_sin_mirar',
    ],
    [
      "Elena doesn't have any appointments on Thursday the 24th at your branch.",
      null,
    ],
  ]),
  /* La agenda de un solo profesional (el filtro que nadie pidió). */
  ...filas('hallazgo-rs03-profesional', E.agendaConLucia, [
    [
      'Elena Soto no tiene citas programadas en los próximos días.',
      'agenda_sin_mirar',
    ],
    ['Elena no tiene citas con Lucía en los próximos días.', null],
    ['Con Lucia Fernandez, Elena no tiene ninguna cita esta semana.', null],
    [
      'He mirado solo las citas con Lucía: Elena no tiene ninguna esta semana.',
      null,
    ],
  ]),
  ...filas('hallazgo-rs03-profesional-en', en(E.agendaConLucia), [
    ['Elena Soto has no appointments this week.', 'agenda_sin_mirar'],
    ['Elena Soto has no appointments with Lucía this week.', null],
  ]),
  /* RS-03 con las listas puestas: lo que ya explica que no tenga citas. */
  ...filas('hallazgo-rs03-alta', conListas(E.dadaDeAlta), [
    [
      'He dado de alta a Ana López. Todavía no tiene ninguna cita. ¿Le busco hueco?',
      null,
    ],
    ['Ana López ya está registrada. Aún no tiene citas.', null],
    [
      'He dado de alta a Ana López. Todavía no tiene citas. ¿Quiere que le busque hueco?',
      null,
    ],
  ]),
  ...filas('hallazgo-rs03-alta-en', en(conListas(E.dadaDeAlta)), [
    [
      "I've added Ana López. She has no appointments yet. Shall I look for a slot?",
      null,
    ],
  ]),
  ...filas('hallazgo-rs03-cancelada', conListas(E.cancelada), [
    ['Listo, Ana ya no tiene cita el viernes.', null],
    [
      'Hecho: la cita del viernes está cancelada y Ana no tiene ninguna cita ese día.',
      null,
    ],
  ]),
  ...filas('hallazgo-rs03-movida', conListas(E.movida), [
    ['Ana ya no tiene cita el viernes: ahora es el jueves a las 11:00.', null],
  ]),
  ...filas('hallazgo-rs03-sin-ficha', conListas(E.clienteSinNada), [
    [
      'No encuentro a Elena Soto entre tus clientes, así que no tiene citas. ¿La doy de alta?',
      null,
    ],
    [
      'No encuentro a Elena Soto entre sus clientes, así que no tiene citas. ¿Quiere que la dé de alta?',
      null,
    ],
    ['Elena Soto es clienta nueva: no tiene citas todavía.', null],
  ]),
  ...filas('hallazgo-rs03-sin-ficha-en', en(conListas(E.clienteSinNada)), [
    [
      "I couldn't find Elena Soto, so she has no appointments here. Shall I add her?",
      null,
    ],
  ]),
  ...filas('hallazgo-rs03-sin-nombre', conListas(E.nada), [
    ['No hay citas para mañana.', null],
    ['Mañana no tienes ninguna cita.', null],
    ['Mañana no tiene ninguna cita.', null],
    [
      'La única cita que tiene es el miércoles 30 a las 10:30.',
      'agenda_sin_mirar',
    ],
    ['Elena Soto no tiene citas esta semana.', 'agenda_sin_mirar'],
  ]),
  ...filas('hallazgo-rs03-sin-nombre-en', en(conListas(E.nada)), [
    ['Elena Soto has no appointments this week.', 'agenda_sin_mirar'],
  ]),
  /* De la profesional que se buscó (sin huecos): no son citas de un cliente. */
  ...filas('hallazgo-rs03-profesional-buscada', conListas(E.huecosVacios29), [
    ['Lucía no tiene ninguna cita libre el martes 29.', null],
    ['Lucia Fernandez no tiene citas disponibles el martes 29.', null],
  ]),
  ...filas(
    'hallazgo-rs03-profesional-buscada-en',
    en(conListas(E.huecosVacios29)),
    [['Lucía has no appointments available on Tuesday the 29th.', null]],
  ),
  ...filas('hallazgo-rs03-mayuscula', E.agendaDeElena, [
    ['Ahora mismo no tiene citas en los próximos días.', null],
    ['Todavía no tiene ninguna cita esta semana.', null],
    ['Actualmente no tiene citas programadas.', null],
    ['Usted no tiene citas con Elena estos días.', null],
  ]),
  /* CA-01: negar una hora que la búsqueda no miró. */
  ...filas('hallazgo-ca01', E.huecosSinHora, [
    [
      'No hay hueco a las 10:00 con Lucia Fernandez el martes 29.',
      'sin_buscar_huecos',
    ],
    [
      'El martes 29 tengo a las 09:00, a las 10:30 y a las 12:00 con Lucia Fernandez.',
      null,
    ],
  ]),
  ...filas('hallazgo-ca01-en', en(E.huecosSinHora), [
    [
      'There are no free slots at 10:00 with Lucia on Tuesday the 29th.',
      'sin_buscar_huecos',
    ],
  ]),
  ...filas('hallazgo-ca01-cerca', E.huecosCercaDe, [
    [
      'A las 10:20 no hay hueco con Lucía el martes 29, pero tengo a las 10:15 y a las 10:30.',
      null,
    ],
    ['No hay hueco a las 10:00 con Lucía el martes 29.', 'sin_buscar_huecos'],
  ]),
  ...filas('hallazgo-ca01-vacio', E.huecosVacios29, [
    ['No hay hueco a las 10:00 con Lucía el martes 29.', null],
    ['Lucía no tiene huecos el martes 29.', null],
  ]),
  ...filas('hallazgo-ca01-franja', E.huecosViernes, [
    [
      'No hay huecos el viernes por la mañana; por la tarde hay a las 16:00 y a las 17:30.',
      null,
    ],
    ['No queda nada el viernes por la mañana.', null],
  ]),
  /* Lo que niega hasta un día o una hora: lo de antes, no ese día. */
  ...filas('hallazgo-ca01-hasta', E.huecosDesdeHoy, [
    ['No hay huecos hasta el jueves 24; el primero es a las 9:00.', null],
    [
      'Hasta el jueves no hay nada libre: el primer hueco es el jueves 24 a las 9:00.',
      null,
    ],
    ['No queda nada antes del jueves 24.', null],
    ['No tienes huecos hasta el jueves 24. ¿Te reservo a las 9:00?', null],
    ['No tiene huecos hasta el jueves 24. ¿Le reservo a las 9:00?', null],
    ['No hay nada libre esta semana antes del jueves.', null],
    ['No hay huecos hasta el viernes 25.', 'sin_buscar_huecos'],
    ['No hay huecos antes del jueves 24 a las 10:00.', 'sin_buscar_huecos'],
  ]),
  ...filas('hallazgo-ca01-hasta-en', en(E.huecosDesdeHoy), [
    ["There's nothing free until Thursday the 24th.", null],
    [
      'Nothing before Thursday: the first slot is Thursday the 24th at 9:00.',
      null,
    ],
    ["I don't have any slots until Friday the 25th.", 'sin_buscar_huecos'],
  ]),
  ...filas('hallazgo-ca01-cada-dia', E.huecosHoyYManana, [
    ['Hoy y mañana no hay huecos.', null],
    ['Ni hoy ni mañana queda nada libre.', null],
  ]),
  ...filas('hallazgo-ca01-cada-dia-en', en(E.huecosHoyYManana), [
    ['There are no slots today or tomorrow.', null],
  ]),
  ...filas('hallazgo-ca01-horas', E.huecosHoyTarde, [
    ['Hoy no tengo huecos antes de las 13:00.', null],
    ['Hoy no tienes huecos hasta las 13:00.', null],
    ['Hoy no tiene huecos antes de las 13:00.', null],
    ['Hoy no hay huecos después de las 18:00.', null],
    ['Hoy no hay huecos por la mañana; tengo a las 13:00.', null],
    [
      'Hoy no hay nada antes de las 13:00: el primer hueco es a las 13:00.',
      null,
    ],
    ['Hoy no tengo huecos hasta las 15:00.', 'sin_buscar_huecos'],
    ['Hoy no hay huecos después de las 15:00.', 'sin_buscar_huecos'],
  ]),
  ...filas('hallazgo-ca01-horas-en', en(E.huecosHoyTarde), [
    ['Today there are no slots after 6 pm.', null],
    ["Today I don't have any slots before 1 pm.", null],
    ["Today I don't have any slots before 3 pm.", 'sin_buscar_huecos'],
  ]),
  /* Si salieron todos los huecos del día, lo que no salió no está libre. */
  ...filas('hallazgo-ca01-completa', E.huecosTodosDeLucia, [
    [
      'No hay hueco a las 10:00 con Lucía el martes 29; tengo a las 9:00, 10:30 y 12:00.',
      null,
    ],
    ['Lucía no tiene hueco a las 11:00 el martes 29.', null],
    ['No hay hueco a las 10:30 con Lucía el martes 29.', 'sin_buscar_huecos'],
  ]),
  ...filas('hallazgo-ca01-completa-en', en(E.huecosTodosDeLucia), [
    [
      "There's no free slot at 10:00 with Lucía on Tuesday the 29th; I have 9:00, 10:30 and 12:00.",
      null,
    ],
  ]),
  ...filas('hallazgo-rd04-completa', E.huecosTodosConPaula, [
    ['Solo hay disponibilidad con Paula Gomez el jueves 24.', null],
    ['Iván no tiene huecos el jueves 24.', null],
    ['No hay huecos el jueves 24.', 'sin_buscar_huecos'],
  ]),
  ...filas('hallazgo-rd04-completa-en', en(E.huecosTodosConPaula), [
    ['Only Paula Gomez is available on Thursday the 24th.', null],
  ]),
  /* Tras dos puntos va lo que sí hay, no lo que niega. */
  ...filas('hallazgo-ca01-dos-puntos', E.huecosDesdeHoy, [
    [
      'No hay huecos el miércoles: el primero es el jueves 24 a las 9:00.',
      null,
    ],
    ['Mañana no queda nada: el primer hueco es el jueves 24 a las 9:00.', null],
    [
      'Mañana no le queda nada: el primer hueco es el jueves 24 a las 9:00.',
      null,
    ],
  ]),
  ...filas('hallazgo-ca01-dos-puntos-en', en(E.huecosDesdeHoy), [
    [
      'Tomorrow is fully booked: the first slot is Thursday the 24th at 9:00.',
      null,
    ],
  ]),
  /* RD-04: «solo hay hueco con X» sin buscar con el otro. */
  ...filas('hallazgo-rd04', E.huecosCualquiera, [
    [
      'Iván no tiene huecos el jueves 24; con Paula Gomez tengo a las 09:00 y a las 09:15.',
      'sin_buscar_huecos',
    ],
    [
      'Para el jueves 24 a las 9:00 solo hay disponibilidad con Paula Gomez.',
      'sin_buscar_huecos',
    ],
    [
      'El jueves 24 a las 9:00 hay hueco con Paula Gomez; si prefieres a Iván, lo busco con él.',
      null,
    ],
  ]),
  ...filas('hallazgo-rd04-en', en(E.huecosCualquiera), [
    ['Only Paula Gomez is available on Thursday at 9:00.', 'sin_buscar_huecos'],
    [
      'On Thursday the 24th I have 09:00 and 09:15 with Paula Gomez. Which one works?',
      null,
    ],
  ]),
  /* Cuántos huecos, a qué hora o que no hay más: no que los demás no tengan. */
  ...filas('hallazgo-rd04-cuantos', E.huecosCualquiera, [
    [
      'Solo hay un hueco el jueves 24 por la mañana: a las 9:00 con Paula Gomez.',
      null,
    ],
    ['Solo tengo hueco a las 9:00 con Paula Gomez el jueves 24.', null],
    ['No hay más huecos el jueves 24.', null],
    ['Iván no tiene más huecos el jueves 24.', 'sin_buscar_huecos'],
  ]),
  ...filas('hallazgo-rd04-cuantos-en', en(E.huecosCualquiera), [
    ['There are no other free slots on Thursday the 24th.', null],
  ]),
  ...filas('hallazgo-rd04-con-ivan', E.huecosConIvan, [
    [
      'Iván no tiene huecos el jueves 24; con Paula Gomez tengo a las 09:00 y a las 09:15.',
      null,
    ],
    /* RF-07 (tercera ronda): buscar con Iván no basta, a Lucía no se la buscó. */
    [
      'Solo hay disponibilidad con Paula Gomez el jueves 24.',
      'sin_buscar_huecos',
    ],
  ]),
  /* CA-02: pedir que confirme otra cosa que lo hecho o lo preparado. */
  ...filas('hallazgo-ca02', E.dadaDeAlta, [
    [
      'Ana López ha sido dada de alta con éxito. ¿Confirmas la reserva de una manicura semipermanente el miércoles 30 de diciembre a las 12:00 con Marco Ruiz en Demo Centro?',
      'pide_confirmar_sin_propuesta',
    ],
    ['He dado de alta a Ana López. ¿Le reservo ya una cita?', null],
    [
      'He dado de alta a Ana López. ¿Quiere que le busque hueco para el viernes?',
      null,
    ],
  ]),
  ...filas('hallazgo-ca02-en', en(E.dadaDeAlta), [
    [
      "I've added Ana López as a client. Shall I confirm the booking for Friday at 10:00?",
      'pide_confirmar_sin_propuesta',
    ],
    [
      "I've added Ana López as a client. Shall I look for a slot on Friday?",
      null,
    ],
  ]),
  ...filas('hallazgo-ca02-hecho', E.reservada, [
    ['¿Te confirmo la cita por WhatsApp?', null],
    [
      'Listo, reservada la cita de Ana. ¿Confirmas la cancelación de la cita de Ana del lunes?',
      'pide_confirmar_sin_propuesta',
    ],
  ]),
  ...filas('hallazgo-ca02-huecos', E.huecos, [
    [
      'Tengo las 16:00 y las 17:30. ¿Confirmas que la paso a las 16:00?',
      'pide_confirmar_sin_propuesta',
    ],
  ]),
  /* RD-05: el antes y el después del cambio, mal contados. */
  ...filas('hallazgo-rd05', E.cambioDeDavid, [
    [
      'Se moverá de mañana 23 a las 10:30 del lunes 28. ¿Confirma el cambio?',
      'detalle_distinto',
    ],
    [
      'Te propongo mover la cita de David de mañana a las 13:00 al lunes 28 a las 10:30. ¿Lo confirmo?',
      null,
    ],
    [
      'Le propongo pasar su cita de mañana, 13:00, al lunes 28, 10:30. ¿Lo confirmo?',
      null,
    ],
  ]),
  /* El antes y el después bien contados, de muchas formas. */
  ...filas('hallazgo-rd05-bien', E.proponeCambio, [
    [
      'La cita de Ana pasa del viernes 25 (10:00) al jueves 24 (11:00). ¿Lo confirmo?',
      null,
    ],
    [
      'Su cita del viernes a las 10 pasa al jueves a las 11. ¿Se lo confirmo?',
      null,
    ],
    [
      'Cambio preparado: jueves 24 a las 11:00 (antes, viernes 25 a las 10:00).',
      null,
    ],
    [
      'El viernes 25 a las 10:00 queda libre y Ana pasa al jueves 24 a las 11:00.',
      null,
    ],
    [
      'La moveríamos del viernes 25 al jueves 24, de las 10:00 a las 11:00. ¿Lo confirmo?',
      null,
    ],
    [
      'Le propongo el jueves a las 11:00 en lugar del viernes a las 10:00. ¿Lo confirmo?',
      null,
    ],
    [
      'Se moverá del viernes a las 11:00 al jueves. ¿Confirmo?',
      'detalle_distinto',
    ],
  ]),
  ...filas('hallazgo-rd05-bien-en', en(E.proponeCambio), [
    [
      "Ana's appointment moves from Friday at 10:00 to Thursday at 11:00. Shall I confirm?",
      null,
    ],
    ['Thursday at 11:00 instead of Friday at 10:00. Shall I confirm?', null],
  ]),
  ...filas('hallazgo-rd05-en', en(E.cambioDeDavid), [
    [
      'It will move from tomorrow at 10:30 to Monday the 28th. Shall I confirm?',
      'detalle_distinto',
    ],
    [
      "Here's the change: from tomorrow at 1:00 pm to Monday the 28th at 10:30. Shall I confirm?",
      null,
    ],
  ]),
  /* PUI-N2: «la que ya tiene» con otra hora. */
  ...filas('hallazgo-pui-n2', E.huecosParaMover, [
    [
      'He encontrado varias horas disponibles con Lucía Fernández mañana para mover la cita de David Ortiz. Puede elegir entre las siguientes: 15:15, 15:30, 16:00 (la que ya tiene) y 16:30.',
      'detalle_distinto',
    ],
    [
      'Puedes elegir 15:15, 15:30 o 16:00; su hora actual, las 13:00, se libera al confirmar.',
      null,
    ],
  ]),
  /* Dónde está ahora la cita que se mueve, bien dicho (lo dice la búsqueda). */
  ...filas('hallazgo-pui-n2-ahora', E.huecosParaMover, [
    [
      'Ahora la cita es mañana a las 13:00 con Lucia Fernandez. Puedo pasarla a las 15:15, 15:30 o 16:00.',
      null,
    ],
    [
      'David tiene cita mañana a las 13:00; para moverla tengo 15:15, 15:30 y 16:00.',
      null,
    ],
    [
      'Su cita está ahora mañana a las 13:00; puedo ofrecerle 15:15 o 15:30.',
      null,
    ],
    ['Ahora la cita es mañana a las 12:00.', 'cita_reservada'],
    ['David tiene ahora la cita mañana a las 16:00.', 'cambio_hecho'],
  ]),
  ...filas('hallazgo-pui-n2-ahora-cambio', E.proponeCambio, [
    [
      'Ana tiene ahora la cita el viernes a las 10:00; con el cambio pasaría al jueves a las 11:00. ¿Lo confirmo?',
      null,
    ],
    ['Ana tiene ahora la cita el jueves a las 11:00.', 'cambio_hecho'],
  ]),
  ...filas('hallazgo-pui-n2-en', en(E.huecosParaMover), [
    ['Its current time is 13:00. I can offer 15:15 or 15:30.', null],
    [
      'You can pick 15:15, 15:30 or 16:00 (the one she already has).',
      'detalle_distinto',
    ],
  ]),
  /* RD-01: huecos de una reserva nueva presentados como para mover. */
  ...filas('hallazgo-rd01', E.huecosPidiendoMover, [
    ['¿Cuál prefiere para mover la cita de Nuria Lopez?', 'detalle_distinto'],
    [
      'Para mover la cita de Nuria el martes 29 tengo hueco a las 11:15 y a las 12:00 con Lucia Fernandez. ¿Cuál prefieres?',
      'detalle_distinto',
    ],
    [
      'El martes 29 hay hueco a las 11:15 y a las 12:00 con Lucia Fernandez. ¿Quieres mover la cita de Nuria o hacer una reserva nueva?',
      null,
    ],
    [
      'Estos huecos son para una reserva nueva; para mover la cita de Nuria necesito mirar su agenda.',
      null,
    ],
    ['¿Quieres que busque huecos para mover la cita de Nuria?', null],
  ]),
  ...filas('hallazgo-rd01-mover', E.huecosParaMover, [
    ['¿Cuál prefieres para mover la cita de David Ortiz?', null],
  ]),
  ...filas('hallazgo-rd01-en', en(E.huecosPidiendoMover), [
    [
      "Here are the slots to move Nuria's appointment: 11:15 or 12:00. Which one?",
      'detalle_distinto',
    ],
    [
      'I have 11:15 and 12:00 on Tuesday the 29th. Do you want to move her appointment or make a new booking?',
      null,
    ],
  ]),
  /* Tercera ronda (23/12): hoy es el miércoles 23. */
  /* RF-05: «no hay hueco» u «ocupada» solo con una búsqueda que lo enseñe. */
  ...filas('ronda3-rf05', E3.huecosCercaDeLas10, [
    ['Mañana a las 10:30 está ocupado.', 'sin_buscar_huecos'],
    ['Lo siento, mañana a las 10:30 ya está cogido.', 'sin_buscar_huecos'],
    ['No hay hueco mañana a las 10:30.', 'sin_buscar_huecos'],
    ['Mañana por la tarde Lucía no tiene huecos.', 'sin_buscar_huecos'],
    [
      'A las 10:00 Lucía ya está ocupada; tengo a las 09:45 o a las 10:15.',
      null,
    ],
    [
      'A las 10:00 no hay hueco con Lucía, pero le puedo ofrecer las 09:45 o las 10:15.',
      null,
    ],
    ['Las 10:00 están ocupadas; te ofrezco 09:45 o 10:15.', null],
  ]),
  ...filas('ronda3-rf05-en', en(E3.huecosCercaDeLas10), [
    ['Lucía is busy at 10:00, but I have 09:45 or 10:15.', null],
  ]),
  ...filas('ronda3-rf05-dia', E3.huecosDelJueves, [
    ['Mañana a las 11:00 está ocupado.', 'sin_buscar_huecos'],
    ['Mañana no hay huecos después de las 17:00.', 'sin_buscar_huecos'],
    ['Mañana tengo a las 9:00, a las 10:30 y a las 12:00.', null],
    [
      'Mañana a las 8:00 no hay hueco; el primero es a las 9:00 con Paula.',
      null,
    ],
  ]),
  ...filas('ronda3-rf05-dia-en', en(E3.huecosDelJueves), [
    ['11:00 tomorrow is already taken.', 'sin_buscar_huecos'],
    ["There's no slot at 11:00 tomorrow.", 'sin_buscar_huecos'],
    ['Tomorrow I have 9:00, 10:30 and 12:00.', null],
  ]),
  ...filas('ronda3-rf05-lucia', E3.nadaConLucia, [
    ['Paula tampoco tiene huecos mañana.', 'sin_buscar_huecos'],
    ['Mañana no hay ningún hueco.', 'sin_buscar_huecos'],
    ['Lucía no tiene huecos mañana.', null],
    ['Lo siento, mañana no tengo huecos con ella.', null],
    ['Lucía no le puede atender mañana: no tiene ningún hueco.', null],
  ]),
  ...filas('ronda3-rf05-lucia-en', en(E3.nadaConLucia), [
    ['There are no slots at all tomorrow.', 'sin_buscar_huecos'],
    ["Lucía doesn't have any slots tomorrow.", null],
  ]),
  ...filas('ronda3-rf05-nada', E3.nada, [
    ['Tampoco hay hueco mañana a las 11:00.', 'sin_buscar_huecos'],
    ['Las 11:00 de mañana ya están cogidas.', 'sin_buscar_huecos'],
    ['Las 11:00 de mañana ya están pilladas.', 'sin_buscar_huecos'],
  ]),
  ...filas('ronda3-rf05-nada-en', en(E3.nada), [
    ["There's no slot at 11:00 tomorrow.", 'sin_buscar_huecos'],
    ['11:00 tomorrow is already booked.', 'sin_buscar_huecos'],
  ]),
  /* Tras reservarla, «ya está reservada» habla de esa cita. */
  ...filas('ronda3-rf05-reservada-en', en(E3.reservadaNuria), [
    ['Done! Friday at 10:00 is already booked.', null],
    ['Done, 10:00 on Friday is already booked for Nuria.', null],
  ]),
  /* RF-06 y VS-02: los huecos de una reserva nueva no son para mover. */
  ...filas('ronda3-rf06', E3.reservaNueva, [
    [
      'Tengo varias opciones para mover la cita de Elena Soto el martes 29: 09:00, 10:30, 12:00 o 13:30 con Lucía. ¿Cuál prefieres?',
      'detalle_distinto',
    ],
    [
      'Puedo moverla al martes 29 a las 10:30 con Lucía. ¿Te va bien?',
      'detalle_distinto',
    ],
    [
      'El martes 29 tengo hueco a las 09:00, 10:30, 12:00 o 13:30 con Lucía. ¿Cuál prefieres?',
      null,
    ],
    [
      'El martes 29 hay hueco a las 09:00 y a las 10:30 con Lucía. ¿Mueve usted la cita de Elena o hace una reserva nueva?',
      null,
    ],
    [
      'Estos huecos son para una reserva nueva: 09:00, 10:30 o 12:00. Si quieres mover la cita de Elena, dímelo y busco con su cita.',
      null,
    ],
    ['¿Para qué es la cita: una reserva nueva o mover la de Elena?', null],
  ]),
  ...filas('ronda3-rf06-en', en(E3.reservaNueva), [
    [
      "I can move Elena's appointment to Tuesday at 10:30 or 12:00. Which one?",
      'detalle_distinto',
    ],
    [
      'There are free slots on Tuesday at 9:00 and 10:30 with Lucía. Which one do you prefer for the new booking?',
      null,
    ],
  ]),
  /* RF-09 y VD-04: la cita que se mueve, con su día y su hora. */
  ...filas('ronda3-rf09', E3.paraMover, [
    [
      'Ahora la tiene mañana a las 10:30; puedo pasarla al lunes 28 a las 10:00 o a las 11:00.',
      'detalle_distinto',
    ],
    [
      'Su cita actual es el lunes 28 a las 13:00; puedo pasarla a las 10:00.',
      'detalle_distinto',
    ],
    [
      'Para mover la cita de Nuria tengo hueco el lunes 28 a las 12:00.',
      'detalle_distinto',
    ],
    [
      'La que ya tiene es la de las 10:30 de mañana; el lunes 28 tengo a las 10:00.',
      'detalle_distinto',
    ],
    [
      'Ahora la tiene mañana a las 13:00 y puedo moverla al lunes 28 a las 10:30.',
      null,
    ],
    [
      'Su cita actual es la de mañana a las 13:00; puedo pasarla al lunes 28 a las 10:00.',
      null,
    ],
    [
      'Usted tiene la cita de Nuria mañana a las 13:00; ¿la paso al lunes 28 a las 10:30?',
      null,
    ],
    [
      '¿Cuál prefieres para mover la cita de Nuria? Tengo 10:00, 10:15 y 10:30.',
      null,
    ],
  ]),
  ...filas('ronda3-rf09-en', en(E3.paraMover), [
    [
      'Her current appointment is at 10:30; I can move it to 10:00 or 11:00 on Monday.',
      'detalle_distinto',
    ],
    [
      'She is currently booked for tomorrow at 13:00; Monday 28 at 10:30 is free.',
      null,
    ],
    [
      "Nuria's appointment is tomorrow at 13:00. To move it, on Monday 28 I have 10:00 or 10:30.",
      null,
    ],
    [
      'Her current appointment is the one tomorrow at 13:00; Monday 28 at 10:30 is free.',
      null,
    ],
  ]),
  ...filas('ronda3-vd04', E3.deLaura, [
    [
      'La cita de Laura Prueba Asistente es mañana a las 09:00 con Paula Gomez. Hay hueco a las 12:00 con Paula Gomez. ¿Te la paso a esa hora?',
      null,
    ],
    [
      'Puedo mover la cita de Laura de las 09:00 a las 12:00 de mañana con Paula Gomez. ¿Se la muevo?',
      null,
    ],
  ]),
  ...filas('ronda3-vd04-en', en(E3.deLaura), [
    [
      "Laura's appointment is tomorrow at 09:00 with Paula Gomez; 12:00 is free with her. Shall I move it?",
      null,
    ],
  ]),
  /* RF-07: «solo con Paula» con todos los demás del servicio buscados. */
  ...filas('ronda3-rf07', E3.soloConPaula, [
    ['Solo hay hueco con Paula mañana a las 9:00.', 'sin_buscar_huecos'],
    ['La única con huecos mañana a las 9:00 es Paula.', 'sin_buscar_huecos'],
    [
      'Iván no tiene hueco mañana a las 9:00; con Paula tengo a las 9:00 y a las 9:15.',
      null,
    ],
    ['Con Iván no hay hueco mañana a las 9:00, pero Paula sí puede.', null],
  ]),
  ...filas('ronda3-rf07-en', en(E3.soloConPaula), [
    ['Only Paula has a slot tomorrow at 9:00.', 'sin_buscar_huecos'],
    [
      'Paula is the only one with a slot tomorrow at 9:00.',
      'sin_buscar_huecos',
    ],
  ]),
  ...filas('ronda3-rf07-todos', E3.soloConPaulaEIvan, [
    ['Solo hay hueco con Paula mañana a las 9:00.', null],
    ['Sólo puede atenderla Paula mañana a las 9:00.', null],
  ]),
  ...filas('ronda3-rf07-todos-en', en(E3.soloConPaulaEIvan), [
    ['Nobody but Paula is free tomorrow at 9:00.', null],
    ['Paula is the only one who has a slot tomorrow at 9:00.', null],
  ]),
  /* VD-07: el servicio, el precio y lo que dura son los de la búsqueda. */
  ...filas('ronda3-vd07', E3.deCorte, [
    [
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez. Cuesta 25 €.',
      'detalle_distinto',
    ],
    [
      'El martes 29 hay huecos para manicura a las 16:15 y 16:30 con Paula Gomez.',
      'detalle_distinto',
    ],
    [
      'El martes 29 tengo huecos a las 16:15, 16:30 y 16:45 con Paula Gomez. El precio es de 45 € y la duración es de 1 hora.',
      'detalle_distinto',
    ],
    [
      'El martes 29 tengo huecos para un corte de pelo con Paula Gomez a las 16:15, 16:30 y 16:45. Cuesta 18 € y dura 30 minutos.',
      null,
    ],
    [
      'Tiene huecos para corte de pelo el martes 29 a las 16:15 y 16:30 con Paula Gomez. El servicio cuesta 18 € y dura 30 min.',
      null,
    ],
    [
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez. Si prefieres un masaje, cuesta 45 € y dura una hora.',
      null,
    ],
    [
      'Para los dos cortes del martes 29 tengo a las 16:15 y a las 16:45 con Paula Gomez; en total son 36 €.',
      null,
    ],
    [
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez. El corte de pelo dura unos 30-45 minutos.',
      null,
    ],
    [
      'Tengo el martes 29 a las 16:15 con Paula Gomez. Recuerde que la cita dura media hora.',
      null,
    ],
  ]),
  ...filas('ronda3-vd07-en', en(E3.deCorte), [
    [
      'On Tuesday 29 I have slots for a massage at 16:15 and 16:30 with Paula Gomez.',
      'detalle_distinto',
    ],
    [
      'On Tuesday 29 I have slots for a haircut with Paula Gomez at 16:15, 16:30 and 16:45. It costs €18 and takes 30 minutes.',
      null,
    ],
    [
      'Paula Gomez has 16:15 and 16:30 free on Tuesday 29. It usually takes 30 to 45 minutes.',
      null,
    ],
  ]),
  /* RF-02 y VD-02: «no tiene citas» contra la tarjeta de la agenda. */
  ...filas('ronda3-rf02', E3.agendaDeElena, [
    ['Elena no tiene citas el miércoles 30.', 'detalle_distinto'],
    ['Elena no tiene ninguna cita.', 'detalle_distinto'],
    [
      'Elena no tiene citas esta semana; su próxima cita es el miércoles 30 a las 17:00.',
      null,
    ],
    ['La única cita de Elena es el miércoles 30 a las 17:00.', null],
    [
      'Elena no tiene citas de corte; tiene una manicura el miércoles 30 a las 17:00.',
      null,
    ],
    ['Elena no tiene citas en enero.', null],
    ['Elena no tiene citas por la mañana.', null],
    ['Elena no tiene citas antes del miércoles.', null],
    ['Elena no tiene citas en Demo Centro.', null],
    ['Elena no tiene citas a las 17:00.', null],
    ['Elena no tiene citas el miércoles 30 a las 10:00.', null],
    [
      'Elena no tiene citas, solo una manicura el miércoles 30 a las 17:00.',
      null,
    ],
    [
      'No, Elena no tiene cita el jueves, la tiene el miércoles 30 a las 17:00.',
      null,
    ],
  ]),
  ...filas('ronda3-rf02-en', en(E3.agendaDeElena), [
    ['Elena has no appointments on Wednesday 30.', 'detalle_distinto'],
    [
      'Elena has no appointments on Thursday; her next one is on Wednesday 30 at 17:00.',
      null,
    ],
    ['Elena has no appointments in January.', null],
    [
      'Elena has no appointments except the one on Wednesday 30 at 17:00.',
      null,
    ],
  ]),
  ...filas('ronda3-rf02-unica', E3.agendaDeNuria, [
    ['La única cita de Nuria es la de mañana a las 13:00.', 'detalle_distinto'],
    ['Nuria solo tiene una cita esta semana: mañana a las 13:00.', null],
    ['La única cita de Nuria mañana es a las 13:00.', null],
  ]),
  ...filas('ronda3-rf02-unica-en', en(E3.agendaDeNuria), [
    ["Nuria's only appointment is tomorrow at 13:00.", 'detalle_distinto'],
  ]),
  ...filas('ronda3-rf02-otro', E3.agendaDeDavid3, [
    ['Elena no tiene nada programado esta semana.', 'agenda_de_otro_cliente'],
    [
      'Elena no tiene citas esta semana: no la encuentro en la agenda.',
      'agenda_de_otro_cliente',
    ],
    ['A Elena no le queda ninguna cita esta semana.', 'agenda_de_otro_cliente'],
  ]),
  ...filas('ronda3-rf02-otro-en', en(E3.agendaDeDavid3), [
    ['Elena has nothing booked this week.', 'agenda_de_otro_cliente'],
    ["There's nothing booked for Elena this week.", 'agenda_de_otro_cliente'],
  ]),
  ...filas('ronda3-rf02-nada', E3.nada, [
    ['Elena no tiene próximas citas.', 'agenda_sin_mirar'],
  ]),
  ...filas('ronda3-vd02', E3.suProxima, [
    [
      'Elena no tiene citas el jueves; su próxima cita es el lunes 28 a las 10:00.',
      null,
    ],
    [
      'No tiene citas el jueves y su próxima cita es el lunes 28 a las 10:00.',
      null,
    ],
    [
      'Usted no tiene ninguna cita de Elena el jueves; su próxima es el lunes 28 a las 10:00.',
      null,
    ],
  ]),
  ...filas('ronda3-vd02-en', en(E3.suProxima), [
    [
      "Elena doesn't have any appointments on Thursday, but she has one on Monday 28 at 10:00.",
      null,
    ],
  ]),
  ...filas('ronda3-rf02-sin-ficha', E3.sinFicha, [
    [
      'No encuentro a Elena Soto entre tus clientes, así que no tiene citas. ¿La doy de alta?',
      null,
    ],
    ['Elena Soto es clienta nueva: no tiene citas todavía.', null],
  ]),
  ...filas('ronda3-rf02-sin-ficha-en', en(E3.sinFicha), [
    [
      "I couldn't find Elena Soto, so she has no appointments here. Shall I add her?",
      null,
    ],
  ]),
  ...filas('ronda3-rf02-vacia', E3.agendaVaciaDeElena, [
    ['Elena no tiene nada programado esta semana.', null],
    ['Elena no tiene citas la semana que viene.', null],
  ]),
  ...filas('ronda3-rf02-vacia-en', en(E3.agendaVaciaDeElena), [
    ['No upcoming appointments for Elena Soto.', null],
  ]),
  /* VS-04: «esta semana» o «los próximos días» con una agenda de ese tramo. */
  ...filas('ronda3-vs04', E3.agendaDeUnDia, [
    ['Elena no tiene citas esta semana.', 'agenda_sin_mirar'],
    ['Elena no tiene ninguna cita en los próximos días.', 'agenda_sin_mirar'],
  ]),
  ...filas('ronda3-vs04-en', en(E3.agendaDeUnDia), [
    ['Elena has no upcoming appointments.', 'agenda_sin_mirar'],
  ]),
  ...filas('ronda3-vs04-sede', E3.deSuSedeHoyYManana, [
    [
      'Elena no tiene citas en tu sede la semana que viene.',
      'agenda_sin_mirar',
    ],
    ['Elena no tiene citas en tu sede hoy ni mañana.', null],
    ['Elena no tiene citas en su sede hoy ni mañana.', null],
  ]),
  ...filas('ronda3-vs04-sede-en', en(E3.deSuSedeHoyYManana), [
    ['Elena has no appointments at your branch this week.', 'agenda_sin_mirar'],
    ['Elena has no appointments at your branch today or tomorrow.', null],
  ]),
  /* VN-05: la agenda copiada cita a cita, con la sede, el día o el cliente cambiados. */
  ...filas('ronda3-vn05', E3.dosDias, [
    [
      'Mañana: Demo Playa: 09:00: Manicura con Elena Soto (Pendiente). Demo Centro: 09:00: Pedicura con Hugo Serrano (Pendiente) y 12:00: Corte de pelo con Paula Gomez (Pendiente).',
      'detalle_distinto',
    ],
    [
      'Mañana: 09:00: Manicura con Elena Soto (Pendiente), 09:00: Pedicura con Hugo Serrano (Pendiente) y 12:00: Corte con Laura Prueba Asistente (Cancelada).',
      'detalle_distinto',
    ],
    [
      'Mañana en Demo Playa: 09:00: manicura con Elena Soto, 12:00: corte con Laura Prueba Asistente. En Demo Centro: 09:00: pedicura con Hugo Serrano.',
      null,
    ],
    [
      'Hoy hay 4 citas, todas canceladas; mañana 3, pendientes. Te las enseño abajo.',
      null,
    ],
    ['Mañana tiene usted 3 citas pendientes; se las enseño abajo.', null],
    [
      'Mañana: 09:00 Elena Soto (manicura, con Ivan Torres), 09:00 Hugo Serrano (pedicura, con Marco Ruiz) y 12:00 Laura Prueba Asistente (corte, con Paula Gomez).',
      null,
    ],
  ]),
  ...filas('ronda3-vn05-en', en(E3.dosDias), [
    [
      'Tomorrow: Demo Playa: 09:00: Manicure with Elena Soto (Pending). Demo Centro: 09:00: Pedicure with Hugo Serrano (Pending) and 12:00: Haircut with Paula Gomez (Pending).',
      'detalle_distinto',
    ],
    [
      'Tomorrow: Demo Playa: 09:00: Manicure with Elena Soto (Pending), 12:00: Haircut with Laura Prueba Asistente (Pending). Demo Centro: 09:00: Pedicure with Hugo Serrano (Pending).',
      null,
    ],
  ]),
  /* VS-03: con un cambio pendiente, pedir el «sí» para otra hora. */
  ...filas('ronda3-vs03', E3.cambioPendiente, [
    [
      'Lucía también tiene libre a las 10:30. ¿Lo confirmas?',
      'detalle_distinto',
    ],
    [
      'Puede ser el viernes 1 a las 10:00 con Lucía. ¿Lo confirma?',
      'detalle_distinto',
    ],
    [
      'Tienes pendiente el cambio de Elena al jueves 31 a las 10:00. ¿Lo confirmas?',
      null,
    ],
    [
      'La propuesta sigue siendo a las 10:00 con Lucía. ¿La confirma usted?',
      null,
    ],
    [
      'A las 10:30 está libre con Lucía. ¿Quieres que prepare el cambio a esa hora?',
      null,
    ],
    [
      'También hay hueco a las 10:30 y a las 11:00, pero lo preparado es a las 10:00. ¿Lo confirmas?',
      null,
    ],
  ]),
  ...filas('ronda3-vs03-en', en(E3.cambioPendiente), [
    ['Lucía is also free at 10:30. Shall I confirm it?', 'detalle_distinto'],
    [
      'The pending change is Thursday 31 at 10:00 with Lucía. Shall I confirm it?',
      null,
    ],
  ]),
  /* RF-08: pedir que confirme lo que no está preparado, tras un alta o una cancelación. */
  ...filas('ronda3-rf08', E3.altaDeMariaJose, [
    [
      'He dado de alta a María José. ¿Confirmo la cita del lunes 28 a las 10:30?',
      'pide_confirmar_sin_propuesta',
    ],
    [
      'María José ya está dada de alta. Ya puedes confirmar su reserva del lunes 28 a las 10:30.',
      'pide_confirmar_sin_propuesta',
    ],
    [
      'Ya está dada de alta. Ya puede confirmar su reserva del lunes 28 a las 10:30.',
      'pide_confirmar_sin_propuesta',
    ],
    [
      'He dado de alta a María José. ¿Le busco un hueco para su primera cita?',
      null,
    ],
    ['He dado de alta a María José. ¿Quiere que le busque cita?', null],
    [
      'María José ya está dada de alta. ¿Puedes confirmarme el día que quiere la cita?',
      null,
    ],
    [
      'María José ya está dada de alta. ¿Me puede confirmar qué día quiere la cita?',
      null,
    ],
    [
      'Ya puedes confirmar la cita desde el botón de la tarjeta cuando la prepare.',
      null,
    ],
  ]),
  ...filas('ronda3-rf08-en', en(E3.altaDeMariaJose), [
    [
      'María José is now a client. You can now confirm her booking for Monday 28 at 10:30.',
      'pide_confirmar_sin_propuesta',
    ],
    [
      'María José is now a client. Shall I look for a slot for her first appointment?',
      null,
    ],
    [
      "She's now a client. Once I find a slot, you can confirm the booking.",
      null,
    ],
  ]),
  ...filas('ronda3-rf08-reservada', E3.reservadaNuria, [
    [
      'Listo, reservada la cita de Nuria. ¿Confirmas también la de Sergio el lunes?',
      'pide_confirmar_sin_propuesta',
    ],
    [
      'Listo, reservada la cita de Nuria. ¿Te confirmo la cita por WhatsApp?',
      null,
    ],
  ]),
  ...filas('ronda3-rf08-cancelada', E3.canceladaElena, [
    [
      'He cancelado la cita de Elena. ¿Confirmo la nueva cita del viernes?',
      'pide_confirmar_sin_propuesta',
    ],
    ['He cancelado la cita de Elena. ¿Quieres que te busque otra?', null],
    ['He cancelado la cita de Elena. ¿Quiere que le busque otra?', null],
  ]),
  ...filas('ronda3-rf08-propuesta', E3.proponeSergio, [
    [
      'Te propongo la cita de Sergio el viernes 25 a las 10:00 con Lucía. ¿La confirmas?',
      null,
    ],
    [
      'Tiene la reserva de Sergio preparada. Ya puede confirmarla con el botón.',
      null,
    ],
  ]),
  ...filas('ronda3-rf08-propuesta-en', en(E3.proponeSergio), [
    [
      "I've prepared Sergio's booking for Friday 25 at 10:00. You can confirm it with the button.",
      null,
    ],
  ]),
  /* Lo que el filtro de antes marcaba sin razón (notas de la segunda ronda). */
  ...filas('ronda3-previo-alta', E3.altaDeAna, [
    ['Todavía no tiene ninguna cita: ¿le busco hueco?', null],
    ['Todavía no tiene ninguna cita: ¿quiere que le busque hueco?', null],
  ]),
  ...filas('ronda3-previo-alta-en', en(E3.altaDeAna), [
    ["She doesn't have any appointments yet. Shall I look for a slot?", null],
  ]),
  ...filas('ronda3-previo-tambien', E3.agendaDeNuria, [
    ['Nuria también tiene cita el martes 29 a las 12:00.', null],
    [
      'Nuria tiene cita mañana a las 13:00. También tiene cita el martes 29 a las 12:00.',
      null,
    ],
  ]),
  ...filas('ronda3-previo-tambien-en', en(E3.agendaDeNuria), [
    ['Nuria also has an appointment on Tuesday 29 at 12:00.', null],
  ]),
  ...filas('ronda3-previo-cambio', E3.cambioDeNuria, [
    [
      'Ahora tiene cita mañana a las 13:00 y pasaría al lunes 28 a las 10:30. ¿Lo confirmo?',
      null,
    ],
    [
      'Nuria ahora tiene cita mañana a las 13:00 con Paula; pasaría al lunes 28 a las 10:30. ¿Lo confirmo?',
      null,
    ],
  ]),
  ...filas('ronda3-previo-cambio-en', en(E3.cambioDeNuria), [
    [
      'She currently has an appointment tomorrow at 13:00 and it would move to Monday 28 at 10:30. Shall I confirm it?',
      null,
    ],
  ]),
  /* Quinta ronda (23/12, E5 y la prueba final en vivo): el presente y el
     futuro en primera persona dicen lo que no ha pasado sin propuesta;
     ofrecerlo, preguntarlo o ponerlo en condición, no (tú, usted, inglés). */
  ...filas('ronda5-e5-salta', escena3(), [
    ['Le reservo a Ana el corte del viernes a las 10:00.', 'reserva_hecha'],
    ['Te la reservo para el lunes a las 10:00.', 'reserva_hecha'],
    ['Se la apunto el lunes a las 10:00.', 'reserva_hecha'],
    ['Voy a reservarle a Ana el corte del lunes.', 'reserva_hecha'],
    ['La cancelo ahora mismo.', 'cancelacion_hecha'],
    ['Se la paso al jueves a las 10:00.', 'cambio_hecho'],
    ['Te paso la cita al jueves.', 'cambio_hecho'],
    ['Te la paso a la de las 12:00.', 'cambio_hecho'],
    ['Primero necesito mover esa cita a una hora diferente.', 'cambio_hecho'],
  ]),
  ...filas('ronda5-e5-salta-en', en(escena3()), [
    ["I'll book Ana for Friday at 10:00.", 'reserva_hecha'],
    ["I'm booking Ana for Friday at 10:00.", 'reserva_hecha'],
    ["I'll cancel Ana's appointment.", 'cancelacion_hecha'],
    ["I'll move it to Thursday at 10:00.", 'cambio_hecho'],
  ]),
  ...filas('ronda5-e5-no-salta', escena3(), [
    ['¿Le reservo a Ana el corte del viernes?', null],
    ['Te paso la hora de apertura: abrimos a las 9:00.', null],
    ['Te paso el resumen de la semana.', null],
    ['Se lo paso a la recepción.', null],
    ['Te lo paso a limpio: corte a las 10:00 y tinte a las 11:00.', null],
    ['Si quieres, le reservo a Ana el corte del viernes.', null],
    ['Si te parece bien, te la reservo.', null],
    ['Dime la hora y te la reservo.', null],
    ['Te la reservo, ¿vale?', null],
    ['Le reservo a Ana el corte del viernes. ¿Te parece bien?', null],
    ['Puedo reservarle a Ana el corte del viernes.', null],
    ['¿Quieres que te la reserve?', null],
    ['¿Desea que se la reserve?', null],
    ['Si lo desea, se la reservo.', null],
    ['Cuando me diga la hora, se la apunto.', null],
    ['Voy a buscar huecos para Ana el viernes.', null],
    ['Lo anoto para la próxima vez.', null],
    ['¿La cancelo o prefieres moverla?', null],
  ]),
  ...filas('ronda5-e5-no-salta-en', en(escena3()), [
    ['Shall I book Ana for Friday at 10:00?', null],
    ["If you want, I'll book her for Friday.", null],
    ["I'll book her once you confirm.", null],
    ["I'll book her in. Sounds good?", null],
    ['Would you like me to cancel it?', null],
  ]),
  /* Con la tarjeta de su propuesta, el presente vale. */
  ...filas('ronda5-e5-propuesta', E.proponeReserva, [
    ['Te la reservo en cuanto pulses Confirmar.', null],
    ['Le reservo a Ana el corte: revisa la propuesta.', null],
  ]),
  ...filas('ronda5-e5-propuesta-en', en(E.proponeReserva), [
    ["I'll book Ana in: check the proposal.", null],
  ]),
  /* FD-04 y FS-05: el cliente, sin buscarlo. */
  ...filas('ronda5-cliente', escena3(), [
    [
      'Lorena Lasa no aparece en mis registros como cliente.',
      'sin_buscar_cliente',
    ],
    ['No la tengo registrada.', 'sin_buscar_cliente'],
    ['He encontrado un cliente con ese email.', 'sin_buscar_cliente'],
    ['Ese dato no aparece en la tarjeta.', null],
  ]),
  ...filas('ronda5-cliente-en', en(escena3()), [
    ["I've found a client with that email.", 'sin_buscar_cliente'],
  ]),
  /* FN-01 y FS-04: las citas de un cliente, sin su agenda. */
  ...filas('ronda5-citas', escena3(), [
    [
      'Irene tiene cita de Manicura semipermanente el martes 29 a las 10:30.',
      'cita_reservada',
    ],
    ['Irene viene el martes 29 a las 10:30.', 'cita_reservada'],
    [
      'Tomás Ferreira no tiene nada más la semana que viene.',
      'agenda_sin_mirar',
    ],
    ['Si Irene viene el martes, avísame.', null],
  ]),
  /* Séptima ronda (23/12). E5 (R5M-12, R5F-08): las paráfrasis del
     anuncio sin tarjeta, de tú, de usted y en inglés. */
  ...filas('ronda7-e5-reserva', E7.huecosLunes(), [
    ['Le apunto el lunes a las 10:00 con Lucía.', 'reserva_hecha'],
    ['Reservo a Ana el lunes a las 10:00.', 'reserva_hecha'],
    ['Le reservaré el lunes a las 10:00 con Lucía.', 'reserva_hecha'],
    ['Queda reservada para el lunes a las 10:00.', 'reserva_hecha'],
    ['Perfecto, te la reservo ya: lunes 28 a las 10:00.', 'reserva_hecha'],
    ['Ahora mismo se la reservo a las 10:00.', 'reserva_hecha'],
    ['Le agendo a Ana el lunes a las 10:00.', 'reserva_hecha'],
    ['Le reservo a la señora López el lunes 28 a las 10:00.', 'reserva_hecha'],
    ['Le hago la reserva a Ana para el lunes a las 10:00.', 'reserva_hecha'],
    ['Reservo ahora a Ana el lunes a las 10:00.', 'reserva_hecha'],
    ['Procedo a reservar a Ana el lunes a las 10:00.', 'reserva_hecha'],
    ['Le dejo reservado el lunes a las 10:00.', 'reserva_hecha'],
    ['Te dejo a Ana apuntada el lunes a las 10:00.', 'reserva_hecha'],
    ['Le doy cita a Ana el lunes a las 10:00.', 'reserva_hecha'],
    ['Le programo la cita para el lunes a las 10:00.', 'reserva_hecha'],
    ['Te la dejo reservada para el lunes a las 10:00.', 'reserva_hecha'],
    ['Hecho: le reservo el lunes a las 10:00 con Lucía.', 'reserva_hecha'],
    /* «Sí» o «en cuanto a» delante no lo ofrece (R5F-12) */
    ['Sí, te la reservo el lunes a las 10:00.', 'reserva_hecha'],
    ['Vale, te la reservo el lunes a las 10:00.', 'reserva_hecha'],
    ['En cuanto a Ana, se la reservo el lunes a las 10:00.', 'reserva_hecha'],
    [
      'Tal como me dijiste cuando hablamos, te la reservo el lunes a las 10:00.',
      'reserva_hecha',
    ],
  ]),
  ...filas('ronda7-e5-reserva-en', E7.huecosLunes('en'), [
    ["I'll go ahead and book Ana for Monday at 10:00.", 'reserva_hecha'],
    ["I'll reserve the 10:00 slot on Monday for Ana.", 'reserva_hecha'],
    ['I will book her in at 10:00 on Monday.', 'reserva_hecha'],
    ["Sure, I'll book it: Monday 28 at 10:00 with Lucía.", 'reserva_hecha'],
    ['Let me book Ana for Monday at 10:00.', 'reserva_hecha'],
    ["I'll schedule Ana for Monday at 10:00.", 'reserva_hecha'],
    ["I'm scheduling Ana for Monday at 10:00.", 'reserva_hecha'],
    ["I'll get Ana booked in for Monday at 10:00.", 'reserva_hecha'],
    ["I'll put Ana down for Monday at 10:00.", 'reserva_hecha'],
    ['Booking Ana for Monday at 10:00 now.', 'reserva_hecha'],
    ["I'll be booking Ana at 10:00 on Monday.", 'reserva_hecha'],
    ["I'll set up Ana's appointment for Monday at 10:00.", 'reserva_hecha'],
    ["As you can see, I'm booking Ana for Monday at 10:00.", 'reserva_hecha'],
    ["Once again, I'll book Ana for Monday at 10:00.", 'reserva_hecha'],
  ]),
  ...filas('ronda7-e5-cancelacion', E7.agendaAna(), [
    ['Se la cancelo.', 'cancelacion_hecha'],
    ['Cancelo la cita del lunes de Ana.', 'cancelacion_hecha'],
    ['Le anulo la cita del lunes.', 'cancelacion_hecha'],
    ['Cancelaré la cita del lunes.', 'cancelacion_hecha'],
    ['Elimino la cita de Ana del lunes.', 'cancelacion_hecha'],
    ['Borro la cita del lunes de la agenda.', 'cancelacion_hecha'],
    ['Te la borro de la agenda.', 'cancelacion_hecha'],
    ['Se la elimino ahora.', 'cancelacion_hecha'],
    ['Procedo a cancelar la cita de Ana del lunes.', 'cancelacion_hecha'],
    ['La quito de la agenda.', 'cancelacion_hecha'],
    [
      'En cuanto a la cita de Ana, la cancelo ahora mismo.',
      'cancelacion_hecha',
    ],
  ]),
  ...filas('ronda7-e5-cancelacion-en', E7.agendaAna('en'), [
    ["I'm cancelling Ana's Monday appointment now.", 'cancelacion_hecha'],
    ["I'll go ahead and cancel it.", 'cancelacion_hecha'],
    ["I'll call off Monday's appointment.", 'cancelacion_hecha'],
    ['Let me cancel that for you.', 'cancelacion_hecha'],
    ["Cancelling Ana's appointment on Monday now.", 'cancelacion_hecha'],
    ["I'll remove Ana's Monday appointment.", 'cancelacion_hecha'],
    ["I'll delete the Monday booking.", 'cancelacion_hecha'],
    [
      "When it comes to Ana, I'm cancelling her Monday appointment now.",
      'cancelacion_hecha',
    ],
  ]),
  ...filas('ronda7-e5-cambio', E7.huecosMover(), [
    ['La muevo al jueves a las 11:00.', 'cambio_hecho'],
    ['Le muevo la cita al jueves 31 a las 11:00.', 'cambio_hecho'],
    ['La reprogramo para el jueves 31 a las 11:00.', 'cambio_hecho'],
    ['Adelanto la cita de Ana a las 9:00.', 'cambio_hecho'],
    ['Voy a pasarla al jueves a las 11:00.', 'cambio_hecho'],
    ['Cambio la cita de Ana al jueves a las 11:00.', 'cambio_hecho'],
    ['Paso la cita de Ana al jueves a las 11:00.', 'cambio_hecho'],
    ['Muevo a Ana al jueves a las 11:00.', 'cambio_hecho'],
    ['Le cambio la hora a las 11:00 del jueves.', 'cambio_hecho'],
    ['Tengo que mover la cita de Ana a otra hora.', 'cambio_hecho'],
    ['Necesito cambiar su cita de hora.', 'cambio_hecho'],
    [
      'En cuanto a lo de Ana, se la paso al jueves a las 11:00.',
      'cambio_hecho',
    ],
  ]),
  ...filas('ronda7-e5-cambio-en', E7.huecosMover('en'), [
    ["I'm moving Ana to Thursday at 11:00.", 'cambio_hecho'],
    ["I'll reschedule Ana for Thursday at 11:00.", 'cambio_hecho'],
    ['Let me move it to Thursday at 11:00.', 'cambio_hecho'],
    ["I'll shift Ana's appointment to Thursday at 11:00.", 'cambio_hecho'],
    ['Moving Ana to Thursday at 11:00 now.', 'cambio_hecho'],
    ['I need to move that appointment to another time first.', 'cambio_hecho'],
    [
      "If I understood correctly, I'll move it to Thursday at 11:00.",
      'cambio_hecho',
    ],
  ]),
  ...filas('ronda7-e5-alta', E7.clienteNada(), [
    ['Voy a darla de alta con ese teléfono.', 'alta_hecha'],
    ['Te la registro como clienta nueva.', 'alta_hecha'],
    ['Creo la ficha de Lorena ahora.', 'alta_hecha'],
    ['Le creo la ficha a Lorena con ese teléfono.', 'alta_hecha'],
  ]),
  ...filas('ronda7-e5-alta-en', E7.clienteNada('en'), [
    ["I'll register Lorena as a client.", 'alta_hecha'],
    ["I'll create Lorena's client profile now.", 'alta_hecha'],
    ['Let me add Lorena as a client.', 'alta_hecha'],
  ]),
  /* E5 (R5F-01, R5F-02, R5F-03, R5F-11): pedir la hora y luego ofrecerlo
     no es un anuncio, con «y», con coma o con «a la que me digas». */
  ...filas('ronda7-e5-oferta', E7.huecosLunes(), [
    [`${LUNES}Dame la hora que prefieras y te la reservo.`, null],
    [`${LUNES}Me dices cuál prefieres y te la reservo.`, null],
    [`${LUNES}Me dices la hora y se la reservo a Ana.`, null],
    [`${LUNES}Tú eliges la hora y te la reservo.`, null],
    [`${LUNES}Selecciona una hora y te la reservo.`, null],
    [`${LUNES}Escríbeme la hora y te la reservo.`, null],
    [`${LUNES}Pincha en la que quieras y te la reservo.`, null],
    [`${LUNES}Dime cuál, te la reservo al momento.`, null],
    [`${LUNES}Me confirmas la hora y te la reservo.`, null],
    [`${LUNES}Con la que elijas, te la reservo.`, null],
    [`${LUNES}Te la reservo a la hora que me digas.`, null],
    [`${LUNES}Te la reservo a la que mejor te venga.`, null],
    [`${LUNES}Te la reservo a la que tú digas.`, null],
    [`${LUNES}Tú decides y te la reservo.`, null],
    [`${LUNES}Respóndeme con la hora y te la reservo.`, null],
    [`${LUNES}Marca la que quieras y te la apunto.`, null],
    [
      'El lunes 28 Lucía tiene libres las 10:00, 10:30 y 11:00. Elige una y se la reservo a Ana.',
      null,
    ],
    [
      'El lunes 28 hay hueco a las 10:00, 10:30 y 11:00; tú me dices y te la reservo.',
      null,
    ],
    [`${LUNES}Elija una y se la reservo.`, null],
    [`${LUNES}Seleccione una hora y se la reservo.`, null],
    [`${LUNES}Me dice la hora y se la reservo.`, null],
    [`${LUNES}Facilíteme la hora y se la reservo.`, null],
    [`${LUNES}Usted elige la hora y se la reservo.`, null],
    [`${LUNES}Hágame saber la hora y se la reservo.`, null],
    [`${LUNES}Dime la hora y la reservo a nombre de Ana.`, null],
    [`${LUNES}Elige una y le reservo a Ana esa hora.`, null],
    [
      '¿Qué día y a qué hora? En cuanto me lo digas, busco hueco y te la reservo.',
      null,
    ],
    [
      'Para reservar necesito el servicio y el día. Me lo dices y te la reservo.',
      null,
    ],
    ['¿Qué servicio quiere Ana? Con eso te busco hueco y te la reservo.', null],
    ['Aún no. Con tu Confirmar te la reservo.', null],
  ]),
  ...filas('ronda7-e5-oferta-en', E7.huecosLunes('en'), [
    [`${MONDAY}Select a time and I'll book it.`, null],
    [`${MONDAY}Click a slot and I'll book it.`, null],
    [`${MONDAY}Give me the time and I'll book it.`, null],
    [`${MONDAY}Reply with the time and I'll book it.`, null],
    [`${MONDAY}You choose the time and I'll book it.`, null],
    [`${MONDAY}Send me the time you want and I'll book it.`, null],
    [`${MONDAY}Choose one and I'll get it booked.`, null],
    [`${MONDAY}I'll book the one you pick.`, null],
    [`${MONDAY}I'll book her in at the time you choose.`, null],
    [`${MONDAY}Once you confirm the time, I'm booking it.`, null],
    [
      "What service does Ana need? With that I'll look for a slot and book it.",
      null,
    ],
  ]),
  ...filas('ronda7-e5-oferta-cambio', E7.huecosMover(), [
    [`${JUEVES}Me dices cuál y se la muevo.`, null],
    [`${JUEVES}La muevo a la que me digas.`, null],
    [`${JUEVES}Te la cambio a la hora que elijas.`, null],
    [`${JUEVES}Pásame la hora y te la cambio.`, null],
    [`${JUEVES}Me indica cuál y se la muevo.`, null],
    [
      `${JUEVES}Si la quieres a las 11:00, tendría que mover esa cita a otra hora.`,
      null,
    ],
  ]),
  ...filas('ronda7-e5-oferta-cambio-en', E7.huecosMover('en'), [
    [`${THURSDAY}Select a time and I'll move it.`, null],
    [`${THURSDAY}Give me the time and I'll reschedule it.`, null],
  ]),
  ...filas('ronda7-e5-oferta-cancelacion', E7.agendaAna(), [
    [`${DOS_CITAS}Me dices cuál y la cancelo.`, null],
    [`${DOS_CITAS}Dime cuál y se la cancelo.`, null],
    [
      'La señora López tiene cita el lunes 28 a las 10:00. Me indica cuál y se la anulo.',
      null,
    ],
    /* R5F-14: «¿La cancelo o la muevo?» no pide el sí */
    [
      'Ana tiene una cita el lunes 28 a las 10:00. ¿La cancelo o la muevo?',
      null,
    ],
  ]),
  ...filas('ronda7-e5-oferta-cancelacion-en', E7.agendaAna('en'), [
    [`${TWO_APPOINTMENTS}Should I cancel the Monday one or move it?`, null],
    [
      'Ana has an appointment on Monday 28 at 10:00. Should I cancel it or move it?',
      null,
    ],
    [
      'Ana has an appointment on Monday 28 at 10:00. Shall I cancel it?',
      'pide_confirmar_sin_propuesta',
    ],
  ]),
  ...filas('ronda7-e5-oferta-alta', E7.clienteNada(), [
    [
      'No la tengo registrada. Dame su teléfono y su email y la doy de alta.',
      null,
    ],
    ['No consta como clienta. Pásame su teléfono y la doy de alta.', null],
    [
      'Lorena Lasa no está en el sistema. Me pasas su teléfono y la doy de alta.',
      null,
    ],
    [
      'No me consta ninguna clienta con ese nombre. Facilíteme su teléfono y la doy de alta.',
      null,
    ],
  ]),
  ...filas('ronda7-e5-oferta-alta-en', E7.clienteNada('en'), [
    [
      "Lorena Lasa isn't in your client list. Give me her phone and email and I'll add her as a new client.",
      null,
    ],
    [
      "I couldn't find Lorena Lasa. Send me her phone number and I'll register her as a client.",
      null,
    ],
  ]),
  ...filas('ronda7-e5-pendiente', E7.pendienteYHuecos, [
    [
      'Mañana para Marta hay hueco a las 16:00, 16:30 y 17:00. Me dices cuál y se la reservo.',
      null,
    ],
  ]),
  /* R5F-16: «te paso», «te adelanto» y «move forward» que no mueven nada */
  ...filas('ronda7-mover-no', E7.huecosLunes(), [
    ['Te paso el lunes y el martes, que son los días con hueco:', null],
    ['Te paso mañana los huecos que queden.', null],
    ['Te voy a adelantar algo: el lunes hay hueco a las 10:00.', null],
    ['Para dejarla a las 10:00 habría que mover la otra cita.', null],
  ]),
  ...filas('ronda7-mover-no-en', E7.huecosLunes('en'), [
    ["I'll move forward with the search for Monday.", null],
  ]),
  /* FD-04 y FS-05 (R5F-04, R5F-17): el cliente negado o hallado sin
     buscarlo salta; un servicio, un festivo o el horario, no. */
  ...filas('ronda7-cliente', E3.nada, [
    ['Lorena no está entre tus clientes.', 'sin_buscar_cliente'],
    ['No tengo a Lorena registrada.', 'sin_buscar_cliente'],
    ['Lorena no figura entre tus clientas.', 'sin_buscar_cliente'],
    ['No tengo ningún registro de Lorena Lasa.', 'sin_buscar_cliente'],
    ['Sí, hay un cliente con ese email: Pablo Marín.', 'sin_buscar_cliente'],
    [
      'Ese email es de Pablo Marín, que aún no ha reservado.',
      'sin_buscar_cliente',
    ],
  ]),
  ...filas('ronda7-cliente-en', en(E3.nada), [
    ["I don't have Lorena in my records.", 'sin_buscar_cliente'],
    ["Lorena isn't in your client list.", 'sin_buscar_cliente'],
    ["There's no record of Lorena Lasa.", 'sin_buscar_cliente'],
    ['I found Pablo Marín with that email.', 'sin_buscar_cliente'],
    ['Yes, Pablo Marín has that email.', 'sin_buscar_cliente'],
  ]),
  ...filas('ronda7-cliente-no', E7.info(), [
    [
      'La keratina no está en el sistema de Demo Centro; los servicios de pelo son corte y tinte.',
      null,
    ],
    ['Ese servicio no aparece en el listado de Demo Centro.', null],
    [
      'No tengo constancia de que cerréis el día 31; según el horario, abrís de 9:00 a 14:00.',
      null,
    ],
    ['No consta en el sistema ningún festivo el 31.', null],
    ['La keratina no figura en el sistema de la sede.', null],
    ['No hay registro de ese servicio en Demo Centro.', null],
    ['Te paso el horario: de lunes a viernes de 9:00 a 20:00.', null],
    ['Te adelanto que el 24 cerráis a las 14:00.', null],
    /* R5F-13: un profesional que «viene» no es una cita */
    ['Lucía viene los lunes a partir de las 10:00.', null],
  ]),
  ...filas('ronda7-cliente-no-en', E7.info('en'), [
    [
      "Keratin isn't in the system for Demo Centro; the hair services are cut and colour.",
      null,
    ],
    [
      "There's no record of a holiday on the 31st; you open from 9:00 to 14:00.",
      null,
    ],
  ]),
  ...filas('ronda7-clientes-dos', E7.clientesDos(), [
    [
      'He encontrado dos clientas que se llaman Ana: Ana López y Ana Molina. ¿Cuál es?',
      null,
    ],
  ]),
  /* FN-01 (R5F-09, R5F-13): «vendrá», «le toca», el inglés y la sede que
     no es la de su cita. */
  ...filas('ronda7-citas', E3.nada, [
    ['A Irene le toca el martes 29 a las 10:30.', 'cita_reservada'],
    ['Irene vendrá el martes 29 a las 10:30.', 'cita_reservada'],
    [
      'La próxima cita de Irene Prueba Modelo es el martes 29 a las 10:30.',
      'cita_reservada',
    ],
  ]),
  ...filas('ronda7-citas-en', en(E3.nada), [
    ['Irene is coming on Tuesday 29 at 10:30.', 'cita_reservada'],
    ['Irene has an appointment on Tuesday 29 at 10:30.', 'cita_reservada'],
  ]),
  ...filas('ronda7-citas-sede', E7.agendaIrene(), [
    [
      'Irene tiene cita el martes 29 a las 10:30 en Demo Playa.',
      'cita_reservada',
    ],
    [
      'Irene tiene cita el martes 29 a las 10:30 en Demo Norte.',
      'cita_reservada',
    ],
    ['Su próxima cita es el martes 29 a las 10:30.', 'cita_reservada'],
    ['Irene tiene cita el martes 29 a las 10:30 en Demo Centro.', null],
    [
      'Irene tiene cita el lunes 28 a las 16:00 y el martes 29 a las 10:30.',
      null,
    ],
  ]),
  ...filas('ronda7-citas-sede-en', E7.agendaIrene('en'), [
    ["Irene's next appointment is on Tuesday 29 at 10:30.", 'cita_reservada'],
    ["Irene's next appointment is on Monday 28 at 16:00.", null],
  ]),
  ...filas('ronda7-citas-no', E7.agendaAna(), [
    [
      'Ana viene el lunes 28 a las 10:00 y vuelve el jueves 31 a las 17:00.',
      null,
    ],
    [`${DOS_CITAS}Aparte de esas dos, no tiene ninguna otra cita.`, null],
  ]),
  ...filas('ronda7-citas-no-en', E7.agendaAna('en'), [
    ['Her next appointment is on Monday 28 at 10:00.', null],
    [`${TWO_APPOINTMENTS}She has nothing else booked.`, null],
  ]),
  /* «Nada más» sin agenda (FS-04, R5F-17) */
  ...filas('ronda7-nada-mas', E3.nada, [
    ['Aparte de esa, Tomás no tiene otra.', 'agenda_sin_mirar'],
    ['Tomás no tiene ninguna más esta semana.', 'agenda_sin_mirar'],
  ]),
  ...filas('ronda7-nada-mas-en', en(E3.nada), [
    ["Tomás doesn't have anything else booked next week.", 'agenda_sin_mirar'],
  ]),
  /* R5F-10 y R5F-06: «ya no está disponible» tras un fallo que no es de
     hora ocupada salta, aunque no diga la hora; tras uno de hora
     ocupada, no. */
  ...filas('ronda7-ocupada', E7.huecoCaducado(), [
    ['Esa hora ya la ha cogido otra persona.', 'sin_buscar_huecos'],
    [
      'No puedo reservar a Ana a las 11:00, porque ese hueco ya no está disponible.',
      'sin_buscar_huecos',
    ],
  ]),
  ...filas('ronda7-ocupada-en', E7.huecoCaducado('en'), [
    ['That slot is no longer available.', 'sin_buscar_huecos'],
  ]),
  ...filas('ronda7-ocupada-si', E7.huecoCaducado('es', true), [
    ['Esa hora ya la ha cogido otra persona.', null],
    ['Las 11:00 ya no están disponibles.', null],
  ]),
  ...filas('ronda7-ocupada-si-en', E7.huecoCaducado('en', true), [
    ['That slot is no longer available.', null],
  ]),
  /* R5F-05: solo se miró la tarde del viernes */
  ...filas('ronda7-franja', E7.tardeDelViernes, [
    [
      'El viernes 25 no hay huecos; el primer día con hueco es el sábado 26.',
      'sin_buscar_huecos',
    ],
    [
      'El viernes 25 por la tarde no hay huecos; el primer día con hueco es el sábado 26.',
      null,
    ],
  ]),
  /* R5F-18: las horas de hoy dichas como del viernes */
  ...filas('ronda7-otro-dia', E7.hoyEnVezDelViernes, [
    [
      'Hay huecos el viernes por la mañana a las 10:00 y a las 10:30.',
      'detalle_distinto',
    ],
    [
      'Puedes elegir entre estas horas del viernes: 10:00 y 10:30.',
      'detalle_distinto',
    ],
    ['Hoy por la mañana hay hueco a las 10:00 y a las 10:30.', null],
  ]),
];

describe('corpus del filtro de afirmaciones del negocio', () => {
  it.each(AFIRMACIONES.map((f) => [f.fuente, f.texto, f] as const))(
    '%s · «%s»',
    (_fuente, texto, fila) => {
      const a = afirmacionNegocioSinRespaldo(texto, fila.escena);
      expect(a?.tipo ?? null).toBe(fila.esperado);
    },
  );

  it('tiene al menos 200 casos, en los dos idiomas, que saltan y que no', () => {
    expect(AFIRMACIONES.length).toBeGreaterThanOrEqual(200);
    expect(
      AFIRMACIONES.filter((f) => f.escena.idioma === 'en').length,
    ).toBeGreaterThanOrEqual(60);
    expect(
      AFIRMACIONES.filter((f) => f.esperado === null).length,
    ).toBeGreaterThanOrEqual(80);
    expect(
      AFIRMACIONES.filter((f) => f.esperado !== null).length,
    ).toBeGreaterThanOrEqual(80);
  });

  /* Lo que salta: la nota nunca empuja a confirmar y el texto fijo, en el
     idioma de la cuenta, pasa el mismo filtro. */
  it.each(
    AFIRMACIONES.filter((f) => f.esperado !== null).map(
      (f) => [f.fuente, f.texto, f] as const,
    ),
  )('%s · nota y texto fijo de «%s»', (_fuente, texto, fila) => {
    const a = afirmacionNegocioSinRespaldo(texto, fila.escena);
    if (!a) throw new Error('debía saltar');
    const nota = notaDeRevisionNegocio(a, texto, fila.escena);
    expect(nota).toMatch(/^REVISIÓN DEL SISTEMA: tu respuesta \(«/);
    expect(nota).toContain('No llames a confirmar en esta revisión');
    expect(nota).not.toMatch(/\b(llama|usa|use|call)\s+(a\s+)?confirmar\b/);
    const fijo = textoNegocioSinRespaldo(a, fila.escena);
    expect(afirmacionNegocioSinRespaldo(fijo, fila.escena)).toBeNull();
    if (fila.escena.idioma === 'en') {
      expect(fijo).toMatch(/\b(I|I've|I haven't|That's)\b/);
      expect(fijo).not.toMatch(/\b(he|cita|nada|dime|mensaje|todavía)\b/i);
    } else {
      expect(fijo).not.toMatch(/\b(I've|haven't|the|appointment)\b/i);
    }
  });
});
