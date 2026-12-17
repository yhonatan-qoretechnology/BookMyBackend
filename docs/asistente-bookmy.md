# Asistente Bookmy

Chatbot de la app para los **clientes** (rol `CLIENT`). Busca servicios de
cualquier sector (belleza, barbería, salud, veterinaria, reformas, hoteles…),
ofrece **huecos reales** de la agenda, sugiere **un extra** según el historial y
**reserva** con confirmación expresa. También consulta y cancela citas.

- Viene **apagado** para cada usuario: lo **activa** desde la app, en Ajustes o
  en el propio chat (`PUT /asistente-bookmy/preferencia`). Para que venga
  encendido, cambia `ACTIVO_POR_DEFECTO` en `servicios/config.service.ts`.
- El **superadmin** lo gobierna desde el panel: interruptor general, saludo,
  botones de arranque, topes, modelo y conversaciones. Y lo prueba allí en
  **modo prueba**.
- Los demás roles (negocio, sede, empleado) **no** pueden usarlo (ver
  [Quién puede usarlo](#quién-puede-usarlo)).
- Código: `src/asistente-bookmy/`. Tablas: migración `20261123200000_asistente_bookmy`.

## Cómo funciona

```
App ──POST /chat { texto }──▶ AsistenteBookmyService
                                 │  nota de contexto (hora, perfil, memoria del chat)
                                 ▼
                         Modelo (Anthropic u OpenAI, los mismos proveedores
                                 │          que el asistente de voz)
                                 ▼  pide herramientas
                         HerramientasService ── se ejecutan EN EL BACKEND,
                                 │                con la sesión del usuario
                                 ▼
App ◀── { texto, tarjetas } ── respuesta final
```

A diferencia del asistente de voz (`src/assistant`), aquí **la app no ejecuta
nada**: manda texto y pinta la respuesta. Las tarjetas salen de los datos reales
de cada herramienta, no del texto del modelo: la hora y el precio que ve el
cliente son siempre los buenos.

Las instrucciones (`asistente-bookmy.prompt.ts`) presentan Bookmy como
**multisector**, como el asistente de voz: el modelo no puede rechazar una
petición por ser de otro sector y, si no encuentra nada, vuelve a buscar con la
palabra clave o un sinónimo antes de decir que no hay. Al final llevan las
**categorías reales** de la base de datos (en español), que se leen cada
10 minutos: una categoría nueva aparece sola.

También piden texto plano, sin listas (tampoco para varios negocios u
horarios); cada negocio con el nombre exacto de su tarjeta y la ciudad que da
la herramienta, sin llamarlo «barbería» o «veterinario» si su servicio o su
categoría no lo dicen; `ver_sede` siempre que pregunte un horario, una
dirección o un teléfono; y, si no hay la categoría que busca, decirlo con
claridad y ofrecer lo que sí hay. Para buscar, el nombre de un negocio va en
`texto` tal como lo dijo, con sus mayúsculas («Demo Playa»); un tipo de
negocio, en minúsculas («barbería»); y en `ciudad` solo una ciudad o una zona
de verdad, nunca el nombre de un negocio. Si no hay lo que busca, dice que
**todavía no lo hay en Bookmy** (no «en este momento», como si fuera
pasajero), ofrece algo de las categorías que hay hoy y nada relacionado que no
exista («algo para tu mascota» sin nada de mascotas): los sectores del
principio son lo que puede haber, no lo que hay.

Si aun así el modelo escribe una lista (tres a doce líneas cortas detrás de
una línea que acaba en «:»), `textoPlano` la junta en una frase: «09:00, 10:30,
12:00 y 13:30» («and» si el texto va en inglés). Una lista numerada entera
pierde sus números; si sus líneas llevan comas o acaban en punto, van como
frases seguidas. No toca los párrafos normales, las listas de dos, las
numeraciones mezcladas, las líneas largas ni un bloque con una dirección
(«Calle», «Avda.», «Dirección:», «Street»…): en la ficha de un negocio se
queda igual el bloque de la dirección y se junta el horario.

La nota de contexto de cada turno lleva el **idioma de la app** (el modelo
contesta en ese idioma, salvo que el usuario escriba en otro), las **visitas
pasadas** y las **citas que tiene por delante** por separado (se cuentan en cada
turno: no tener visitas pasadas no quiere decir que no tenga citas), dónde está
(si la app manda su posición, no se le pregunta la ciudad) y la hora con su
huso horario, escrito de forma que no se lea como su ciudad.

También lleva **hoy y los 6 días siguientes**, con su nombre en español y en
inglés y su fecha («hoy jueves (Thursday) 2026-12-17; mañana viernes (Friday)
2026-12-18; …»): «el viernes» o «tomorrow» salen de esa lista, no de memoria.
Los huecos y la propuesta de la memoria del chat llevan su fecha y su
profesional.

Cada turno lleva **una nota de idioma** corta, y va **al final de cada
llamada al modelo**: detrás del mensaje en la primera y detrás de lo que
devuelven las herramientas (que está en español) o de la nota de revisión en
las siguientes. Así es lo último que lee antes de escribir. No se guarda en
el historial. Con Anthropic, su API junta todas las notas de sistema en
`system`, en el mismo orden: allí va la última de ellas. Qué nota va:

- El mensaje escrito está claramente en un idioma (`idiomaClaro`: dos palabras
  o más de ventaja de un idioma sobre el otro): «IDIOMA DE ESTE MENSAJE:
  inglés. This message is in English: answer in English…» (o la de español).
  Manda sobre el idioma de la app y sobre los mensajes anteriores.
- Un **toque en una tarjeta** (`accion`): su texto lo escribe la app en su
  idioma, no la persona. Va siempre «IDIOMA DE LA CONVERSACIÓN: inglés. The
  text of this message comes from a tap in the app…: keep answering in
  English.» (o la de español), también si coincide con el del toque.
- Un mensaje escrito que no deja claro su idioma («ok», «thanks», «Vale»,
  «10:30»): «IDIOMA DE LA CONVERSACIÓN: … This message does not show its
  language clearly: keep answering in English, the language of the
  conversation.».
- Si no se sabe el idioma de la conversación (el primer mensaje es «ok»),
  ninguna: el modelo sigue lo que lee.

El **idioma de la conversación** es el del último mensaje que la persona
**escribió** claro. Se guarda en la memoria del chat (`idiomaEscrito`, solo en
el backend: no está en `asistente-bookmy.tipos.ts`), porque en el historial no
se distingue un toque de lo escrito: de cada mensaje solo se guarda el texto,
no la `accion`, y algunos botones de la app mandan texto sin `accion`. Si aún
no hay ninguno, vale el de la última respuesta del asistente que se ve claro
(las conversaciones de antes de este cambio). Los textos fijos de un toque o
de un mensaje sin idioma claro (el texto vacío, el corte por tiempo, el
Confirmar repetido) van también en ese idioma.

`idiomaClaro` cuenta palabras de pedir, añadir, cambiar o cancelar en los dos
idiomas («also», «add», «cancel», «morning», «monday», «tambien», «anademe»,
«cancela»…). No cuenta nombres de servicios en español ni palabras que salen
en nombres de negocios («barber», «shop», «nails», «spa», «free»): «El Barber
Shop de la calle Larios» es español y «Busca Nails Factory» no dice nada.

### Herramientas obligadas

En algunos mensajes, la **primera** llamada al modelo lleva `tool_choice` con
una herramienta: tiene que usarla antes de contestar. Lo decide
`herramientaObligada` (`logica/intencion.ts`, español e inglés, sin tildes ni
mayúsculas), solo con un mensaje **escrito**: un toque en una tarjeta ya dice
lo que eligió. Ante la duda, no obliga a nada. Las vueltas siguientes van
libres.

- **`confirmar`**: un «sí» a secas («sí», «vale», «ok», «adelante», «de
  acuerdo», «sí, resérvala», «yes please», «go ahead»…, con «por favor» o
  «gracias» si quiere) justo después de la respuesta que enseñó el `resumen`
  (o la `cancelacion`) de la propuesta que sigue pendiente, con su misma
  referencia. Esa respuesta no puede enseñar otra cosa que elegir (un `extra`,
  `huecos` u `opciones`) y solo puede preguntar si lo confirma: con «¿o
  prefieres otra hora?» o «¿quieres añadir algo más?», un «sí» no se sabe a
  qué va. «Sí, pero a las 11», «¿Sí?» o «Sí, y añade una manicura» tampoco:
  lo decide el modelo. `confirmar` sigue comprobando la referencia y que se
  enseñó en un turno anterior.
- **`sugerir_extra`**: pide añadir un servicio («añádeme también una
  manicura», «y también una pedicura», «also add a relaxing massage», «and a
  pedicure too») con la hora ya elegida: una reserva preparada, un extra
  ofrecido en la respuesta anterior o un hueco de la lista elegido (en el
  mensaje anterior o en este: «A las 9:30, y añádeme también una manicura»).
  Lo pedido va en `pedido` aunque el modelo no lo pase. No cuentan una nota,
  una persona, otra cita, «busca también una peluquería» ni un «no».
- **`mis_citas`**: pregunta por sus propias citas o quiere cancelar una, si no
  hay una propuesta esperando su respuesta. Por ejemplo: «¿cuándo es mi
  próxima cita?», «¿qué citas tengo?», «¿Me queda alguna cita?», «¿Me quedan
  citas?», «cancela la del viernes», «Cancélala también», «Cancela también la
  manicura», «¿Y la manicura del miércoles? Cancélala también», «when is my
  next appointment?», «cancel it too». Tiene que mirarlas antes de contestar,
  nunca de memoria. No cuentan «No la canceles», «Cancela la búsqueda»,
  «Cancela la propuesta» ni «¿Me queda bien el pelo corto?». Tampoco si lo
  que pide es **reservar** («Quiero reservar mi próxima cita con Andrea»,
  «Resérvame la próxima cita para el viernes», «Book my next appointment with
  Andrea», «Mi cita de siempre, por favor») ni si pide **ir a esa pantalla**
  de la app («Llévame a mis reservas», «abre mis reservas», «Take me to my
  bookings screen», «open my bookings»): ahí basta el botón `mis_reservas` de
  `abrir_en_app`, salvo que además pregunte algo de ellas o quiera cancelar o
  cambiar una.

Las instrucciones dicen además que use **siempre** `mis_citas` primero para
cualquier pregunta sobre sus citas.

### Nada se da por hecho sin tarjeta

Las tarjetas mandan: el texto nunca puede decir que algo está preparado,
reservado, confirmado, cancelado o cambiado (ni pedir que lo confirme) si nada
lo respalda, ni dar otras horas u otros importes que los de verdad. Tampoco
puede poner los huecos en otro día, decir que un día no hay huecos sin
haberlo mirado, ofrecer un extra que ninguna herramienta ha ofrecido ni
prometer un botón que no está. Las instrucciones lo dicen, y además el
servidor lo comprueba (`logica/afirmaciones.ts`, español e inglés, sin tildes
ni mayúsculas). No afirman nada una frase negada, una pregunta («¿Está
confirmada tu cita del viernes o aún la tienes pendiente?» tampoco pide
confirmar), lo dicho con «si» («Si confirmas, tu cita queda reservada para el
viernes a las 10:00.») ni lo que pasará «cuando confirmes». Lo hecho se
reconoce dicho de muchas formas: «Se ha reservado tu cita», «Ya tienes hora»,
«Te esperamos el viernes», «You're booked», «I've scheduled you for
tomorrow»… Qué respalda cada frase:

| Frase | Ejemplo | La respalda |
|---|---|---|
| Acción hecha | «Te he reservado…», «I've cancelled…» | Solo la tarjeta `confirmada` (o `cancelada`) de **esta** respuesta. |
| Estado de una cita | «Tu cita está confirmada», «it's cancelled» | Esa tarjeta, o lo último que se ejecutó en este chat, en **cualquier** turno (`ultimaEjecutada`: una reserva respalda «confirmada»; una cancelación, «cancelada»), salvo que en esta respuesta un `confirmar` no haya salido. «Confirmada» también con la tarjeta `citas` (`mis_citas` solo trae las que siguen en pie). |
| Preparada o «¿la confirmo?» | «Te he preparado la reserva», «Tu reserva está lista para confirmar», «¿Confirmo la reserva?» | La tarjeta `resumen` (o `cancelacion`) o la propuesta pendiente sin caducar. La propuesta **no** vale si en esta respuesta tocó otro hueco, otra opción o el extra, o se enseñan opciones, huecos o un extra: la frase habla de lo nuevo. «Está lista» también vale con la tarjeta `confirmada` (o `cancelada`) de esta respuesta. |
| Reserva cambiada | «He actualizado tu reserva», «I've moved your booking» | La tarjeta `confirmada` o `cancelada` de **esta** respuesta: desde el chat no se cambia ninguna reserva (se cancela una y se reserva otra). Si lo cambiado es la **propuesta** (la frase pide confirmarla o dice «propuesta», «resumen», «summary»), también la tarjeta `resumen` (o `cancelacion`) de esta respuesta. La propuesta pendiente sola no basta. |
| Huecos en otro día | «El viernes tienes a las 9:00» con la tarjeta de hoy | El día de la tarjeta `huecos` de **esta** respuesta. Solo miran las frases que hablan de esos huecos (dicen una de sus horas, «huecos», «disponibilidad», «slots»…). No cuentan un día negado, «completo» u «ocupado» («booked up», «nothing left»), un horario («de lunes a viernes», «Monday to Saturday»), «de mañana y de tarde» ni un número suelto («the 4 slots»): un día del mes es «el 18», «día 18», «the 18th» u «on the 18th». |
| Datos de una reserva | «Te he reservado el corte a las 10:00 y la manicura a las 10:30.» con solo el corte reservado, o «Corte a las 10:00 y manicura a las 10:30 con Lucía, 33 € en total. ¿Lo confirmo?» con solo el corte preparado | Con respaldo, las horas y los importes de la frase (y de la de al lado si nombra uno de sus servicios) tienen que ser los de la propuesta, los de la reserva hecha en esta respuesta, los de lo último ejecutado en el chat o los de sus citas consultadas. Las horas valen también en 12 horas («4:30» y «16:30»). No cuentan la hora de fin («hasta las 10:30», «de 10:00 a 10:30») ni lo que ofrece aparte («si quieres, también tengo a las 12:00»). |
| Un día sin huecos | «El viernes está completo», «El sábado no hay huecos», «There's no availability on Monday» | Que `buscar_huecos` haya mirado ese día en esta respuesta: del día pedido al de los huecos, o toda la ventana que miró si no encontró ninguno (con un error, ninguno). No cuentan un día cerrado, festivo o en que el profesional libra («el domingo está cerrado»), «los sábados» ni lo dicho con «si» («si el viernes está completo, te busco otro»): eso lo dice su horario. |
| Un botón | «Aquí tienes un botón para abrir tus reservas en la app», «Here's a button to see Demo Centro in the app» | La tarjeta `accion` de esta respuesta (la pone `abrir_en_app`). Los botones de las otras tarjetas (Confirmar, Cancelar, las horas, las opciones, añadir el extra) valen con su tarjeta. |
| Prueba dada por hecha | «Es una reserva simulada; ya está todo listo» | En modo prueba también hace falta su «sí» (o el botón **Confirmar**) para simularla. La respaldan la tarjeta `resumen` o `confirmada` de esta respuesta, o la reserva simulada antes en este chat, con sus mismos datos. |
| Ofrecer un extra con precio | «¿Te añado un tratamiento facial por 40 €?» | Una tarjeta `extra` con ese precio: la de esta respuesta o una anterior del chat desde la última reserva o cancelación hecha. Los precios se leen con los miles de cada país («$ 15.000», «15 000 COP», «1.200 €»). No cuentan «he añadido», las notas para el negocio, los totales («el total sería 33 €»), lo que se añade en la app, lo que va aparte («como otra cita»), «algo más» ni el IVA. Tampoco un precio que el chat ya enseña (opciones, resumen, hueco elegido, servicio más extra). |

«He preparado…» cuenta como una reserva preparada si lo preparado es la
reserva, la cita, la cancelación, el resumen, la propuesta o «todo», si no
dice qué («te la he preparado»), si es algo **de** una reserva («la
información de tu reserva», «the details of your booking», «tu corte del
viernes») o si la frase lleva datos de una reserva (una hora, un precio, un
día). Lo demás es otra cosa: «Te he preparado algunas opciones», «tres
peluquerías cerca de ti», «la carta de Demo Playa», «la disponibilidad de
Lucía», «un resumen de tus próximas citas», «un botón para pagar en la app» o
«I've prepared a few options». Eso vale con una tarjeta de esta respuesta que
lo enseñe (`opciones`, `huecos`, `sede`, `accion` o `citas`) o con opciones o
huecos enseñados en un turno anterior que siguen en el chat; sin ninguna,
también cuenta como afirmación sin respaldo. «He preparado tus citas» o «tus
reservas» habla de las que ya tiene: solo vale con la tarjeta `citas` de esta
respuesta (o una reserva preparada de verdad).

Una pregunta solo cuenta como «pide confirmar» si pide confirmar una reserva,
una cita, una cancelación o la propuesta («¿Confirmo la reserva?», «¿Me
confirmas que quieres reservar…?», «¿Lo confirmas?» con la reserva en el
texto) o nombra el botón **Confirmar**. «¿Lo confirmo?», «¿Confirmamos?» o
«Shall I confirm it?» sin decir qué también cuentan si el texto lleva datos de
una reserva: «Corte con Lucía mañana a las 10:00 por 18 €. ¿Lo confirmo?». Las
preguntas para aclarar algo no cuentan: «¿Me confirmas la ciudad?», «¿Me
confirmas que es para mañana?», «Can you confirm the date?».

1. Si el texto final afirma algo así sin respaldo, se hace **una** llamada más
   al modelo con una nota de sistema corta («REVISIÓN DEL SISTEMA: …») para
   que lo arregle. Solo si queda tiempo dentro de los 45 s del turno. La nota
   nunca le pide confirmar, y desde ese momento `confirmar` **no se ejecuta**
   en ese turno (salvo el botón **Confirmar**): una corrección nunca reserva
   ni cancela sin el «sí» de la persona. Si el modelo inventa «te he
   reservado» después de un «sí» de verdad, la persona tendrá que decir que sí
   otra vez; nunca se reserva sin él.
2. Si aun así lo sigue afirmando, el texto se **sustituye** por uno fijo que
   nunca niega lo que ya se hizo en el chat: «Aún no he preparado esa reserva.
   Elige el servicio y la hora y te enseño el resumen para que lo
   confirmes.» (si lo preparado era otra cosa: «Aún no te he preparado nada.
   Dime qué buscas y te lo enseño.»), «En este mensaje no he hecho ninguna
   reserva nueva; lo que ya reservaste sigue igual…» o, para el estado de una
   cita, «Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que
   te enseñe tus citas?».
   Para las otras tres: «No he cambiado ninguna reserva: desde el chat no
   puedo modificarlas…», «Estos son los huecos libres del viernes 18 de
   diciembre. Elige la hora que prefieras o dime otro día y lo miro.» y «Sigo
   con lo que has elegido, sin añadir nada más…».
   Con otros datos, enseña los de verdad: «Esto es lo que ha quedado
   reservado: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo
   Centro; total: 18 €. Lo demás no está reservado…» o «Te lo he preparado
   así: … Si está bien, dime que sí y lo confirmo.». Un día sin mirar: «Para
   no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que lo
   compruebe para el viernes 18 de diciembre?». Un botón que no está: «Aún no
   te he dejado ningún botón. Si quieres, te preparo uno para abrirlo en la
   app.».
   Va en el idioma del texto del modelo (el de la conversación) o, si no se
   ve claro, en el de la app.

Las dos cosas quedan en las herramientas del mensaje (`revisión`, y
`confirmar … bloqueado (revisión)` si lo intentó), que el panel enseña.

Para eso, el turno le pasa a la revisión los datos de cada cosa
(`respaldoDelTurno`): los de la propuesta, los de la reserva hecha en esta
respuesta, los de lo último ejecutado, los de sus citas consultadas, los días
que miró `buscar_huecos` y si quedan opciones o huecos de un turno anterior.
Un corpus de 228 frases (`afirmaciones.corpus.spec.ts`: de la revisión, de
chats reales y del encargo) fija lo que cuenta y lo que no; con textos de
5.000 letras tarda menos de 20 ms.

En modo prueba, si hay una reserva o una cancelación simulada y el texto no
dice ya que es de prueba («reserva de prueba», «es una prueba», «simulada»,
«es una simulación», «no se ha creado ninguna cita real», «no se ha reservado
nada de verdad», «not real», «nothing real», «no real appointment», «test
booking»…), se le añade el aviso en el idioma del texto. «Prueba a elegir otra
hora» o «tu clase de prueba de yoga» (un servicio que se llama así) no cuentan
como decirlo.

### Herramientas

| Herramienta | Qué hace |
|---|---|
| `buscar_servicios` | Servicio + negocio, con precio, duración y distancia. Ver [Búsqueda](#búsqueda). |
| `ver_sede` | Ficha y carta de servicios de un negocio. Con `nombre` (el negocio que nombró el usuario), comprueba que el `sede_id` es ese: si no, error y sin tarjeta, para que lo busque por su nombre. No cuentan las palabras de sector («peluquería», «spa», «barbería»…) ni la ciudad de la sede: «la peluquería de María» es «Salón María Belleza» y «Estudio Aura Málaga» es Estudio Aura si está en Málaga. Si solo dice sector y ciudad («el spa de Marbella»), el sector tiene que estar en el nombre. Trae dirección, teléfono y horario: las instrucciones piden llamarla siempre que pregunte por ellos. |
| `mi_historial` | Visitas, últimos servicios y profesionales, próximas citas. |
| `buscar_huecos` | Huecos libres reales (opcionalmente con el extra seguido). `fecha`, en la hora del negocio: YYYY-MM-DD, «hoy», «mañana», «pasado mañana» o un día de la semana («viernes», «el próximo lunes», «Friday»). «El viernes que viene» es como «el próximo viernes»: dicho un viernes, el de la semana siguiente. Una franja o una hora detrás del día no lo cambian: «mañana por la mañana» es mañana y «el miércoles por la tarde», el miércoles («Por la mañana» va en `franja`). Si no la entiende (también con dos números, como «18/12») o ya ha pasado, devuelve un error que lo dice (nunca busca hoy en silencio). Si el mensaje nombra otro día, busca ese: ver [El día que nombra](#el-día-que-nombra). |
| `sugerir_extra` | Un extra con sentido: historial, «se suele reservar junto» o misma categoría. Las señales se suman: una más nunca le baja la nota ni lo deja fuera. Ver [El extra](#el-extra). |
| `preparar_reserva` | Vuelve a comprobar el hueco y enseña el resumen con el total. **No reserva.** |
| `confirmar` | Ejecuta la propuesta. Solo si se enseñó en un turno anterior o si el usuario pulsó **Confirmar**. |
| `mis_citas` / `preparar_cancelacion` | Consultar y cancelar (también en dos pasos). `mis_citas` va primero en cualquier pregunta sobre sus citas. Cancelar una cita reservada con su extra no cancela la otra: ver [Cancelar una cita con su extra](#cancelar-una-cita-con-su-extra). |
| `abrir_en_app` | Pone un botón para seguir en una pantalla de la app (p. ej. pagar con tarjeta). No abre nada ni cambia ninguna reserva. Ver [Botón a la app](#botón-a-la-app). |

Si la agenda no encuentra el servicio en esa sede (`buscar_huecos` o
`preparar_reserva`), el error dice cuáles eran, con sus nombres y sus ids, y
qué hacer: ««Color y mechas» (servicio_id 192) no se puede reservar en Demo
Centro (sede_id 5). Puede que esos ids no vayan juntos: vuelve a buscar el
servicio con buscar_servicios y usa el sede_id y el servicio_id de la misma
opción.». Con un profesional que no lo hace allí: «El profesional_id 27 no
hace «Corte de pelo» (servicio_id 190) en Demo Centro (sede_id 5). Búscalo sin
profesional_id o mira con ver_sede quién lo hace.». El panel lo enseña en el
registro de la herramienta.

### Búsqueda

`buscar_servicios` lee **todas** las sedes que ofrecen lo buscado de forma
reservable (hasta 2000, siempre por id) y elige después, así que la misma
búsqueda da siempre lo mismo y la sede más cercana sale aunque vaya la 50 por
id:

- **Con la ubicación** del usuario, la ciudad que diga es una **preferencia**:
  primero las de esa ciudad, por cercanía, y luego las más cercanas de fuera.
- **Sin ubicación**, la ciudad **filtra**: solo las de esa ciudad, por
  valoración. Si no hay ninguna, lo dice.
- La ciudad se compara **sin tildes ni mayúsculas** en los dos lados
  («malaga» encuentra «Málaga»), en municipio, localidad, provincia, dirección
  o nombre de la sede.

Con las 12 primeras sedes se arman las opciones. Sus servicios se leen **sede
a sede** (hasta 20 por sede, por id): una sede con muchos servicios no deja
fuera los de la más cercana. Orden: cercanía con la **misma distancia
redondeada que se enseña** (de 50 en 50 m por debajo de 1 km, de 100 en 100 m
hasta 10 km y luego por km; así «350 m» nunca va detrás de «450 m»), luego
valoración y precio.

Casi todos los servicios están escritos en español. Si una búsqueda en otro
idioma («haircut») no encuentra nada, la nota de la herramienta (y las
instrucciones) le piden al modelo repetirla con la palabra en español («corte
de pelo»), aunque siga hablando en el idioma del usuario.

**Un negocio por su nombre.** Si la búsqueda nombra un negocio («¿Qué
servicios tiene Demo Playa?», «Barbería Paco», «corte de pelo en Bookmy Free
Demo») y ningún servicio lleva la frase entera en su nombre, solo se mira ese
negocio:

- Cuenta como nombrado si dice todas las palabras que distinguen el nombre de
  la sede, o las de su empresa (entonces, todas sus sedes). Las palabras de
  sector y la ciudad de la sede no cuentan, como en `ver_sede`. Si encajan
  varias, gana la que deja menos palabras sin explicar: «Glow Marbella» es esa
  sede, no todas las de Glow.
- Su sector vale dicho con otra palabra del mismo tipo de negocio:
  peluquería, barbería y salón son lo mismo, así que «la peluquería de Paco»
  es Barbería Paco y «el salón de María», Salón María Belleza. «Spa», «uñas»
  o «manicura» no cuentan así porque también son servicios: «masajes relax»
  no es Spa Relax.
- Si solo **una** palabra distingue el nombre («Sede prueba», «Spa Relax»,
  «Clínica Dental», «Demo Centro» en el barrio Centro), suele ser una palabra
  corriente: tiene que decirla tal cual y, si el nombre tiene más, otra suya.
  «Clase de prueba», «masaje relax», «limpieza dental» o «demo» solos no
  nombran ningún negocio; «Sede prueba» o «Demo Centro» sí. Por eso «Paco»
  solo ya no nombra «Barbería Paco» («Barbería Paco» y «la barbería de Paco»
  sí), ni una marca sola una sede que lleva más palabras: entonces se busca
  como siempre.
- Lo que queda de la frase filtra sus servicios: primero la frase entera y
  luego palabra a palabra. Se quitan el nombre, la ciudad de la sede y las
  palabras de la pregunta («qué servicios tiene», «cita», «reservar», «quiero»,
  «mañana», «tarde», «horario», «dirección», «teléfono», «cuánto cuesta»,
  «hours», «address»…). Tampoco son el servicio el día, la fecha, la hora ni
  las palabras de relleno («el viernes», «el 21», «a las 5», «a las cinco y
  media», «next Friday»): de «manicura en Demo Playa a las 10» queda
  «manicura». Si no queda nada («horario de Demo Playa», «quiero una cita en
  Demo Playa mañana», «Demo Playa el viernes»), sale su carta, sin decir que
  no lo tiene.
- Si lo que queda no sale en su carta («¿Tiene Demo Playa tinte?»), también
  sale su carta, con el título «Carta de Demo Playa» («Demo Playa: services»).
  La nota dice que «tinte» no sale en su carta (puede que no lo tengan o que se
  llame de otra forma), que no la presente como si fuera lo que pidió y que use
  `ver_sede` si buscaba el horario o la dirección.
- La tarjeta solo trae ese negocio, y la nota le dice al modelo que son solo
  suyos. Si no tiene nada que se pueda reservar, la nota lo dice para que lo
  diga. La nota también le recuerda que la búsqueda no trae su teléfono, su
  horario ni su dirección: si los pregunta, que llame a `ver_sede` con su
  `sede_id` y conteste con lo que devuelva.
- Un tipo de negocio que también es el nombre de uno no esconde a los demás.
  «Busco una clínica dental en Málaga» enseña las clínicas, con Clínica Dental
  entre ellas, y «una barbería en el centro», las barberías, con Barbería
  Centro. Si pide un servicio, se busca en todos los de ese tipo. Escrito como
  su nombre («Clínica Dental», con mayúsculas) o con lo que lo distingue
  («corte en Clínica Dental», «Barbería Paco»), es ese negocio.
- El nombre puesto en `ciudad` (el modelo a veces lo pone ahí: «tinte» y la
  ciudad «Demo Playa», o «Demo» y «Playa») funciona igual que en el texto. Una
  ciudad o una zona de verdad («Málaga», «Benalmádena») sigue siendo una
  ciudad. Con un negocio nombrado, las opciones no llevan
  `en_la_ciudad_pedida`: la ciudad no filtra, y un «false» se leería como «no
  está donde lo pides».
- Una empresa con varias sedes reparte la tarjeta entre todas (Bookmy Free
  Demo: Demo Centro y Demo Playa), sin cambiar el orden.

Si la frase entera no sale, se busca palabra a palabra (las de 4 letras o
más), aunque quede una sola, y también sin la «s» del plural («manicuras» →
«manicura», «colores» → «color»). Ahí, las palabras del nombre de un negocio
solo se buscan en el nombre de los servicios, no en su descripción: «Demo» no
trae cualquier servicio que diga «demo».

**Lo que no hay.** Si una búsqueda no da nada, su nota lleva las categorías
que hay hoy en Bookmy (hasta 12) y le pide decir con claridad que **todavía
no hay** eso en Bookmy (no «en este momento»), ofrecer algo de esas
categorías si encaja y nada que no esté ahí («ni «algo para tu mascota» ni
servicios parecidos que no existan»). Lo que no dio nada se recuerda en el
resto de la respuesta: si la siguiente búsqueda tampoco da nada, su nota lo
dice («Antes, en esta misma respuesta, tampoco salió nada con «peluquería
canina».»); si da otra cosa, empieza por «En esta misma respuesta,
«peluquería canina» no dio ningún resultado: estas opciones son de
«peluquería». Si no son lo que pidió, empieza diciéndole con claridad que no
hay «peluquería canina» en Bookmy y luego ofrécele esto como lo más
parecido…».

### Botón a la app

`abrir_en_app` con la pantalla `reserva`:

- Si el chat ya tiene el **hueco** elegido o la **propuesta** pendiente, el
  botón lleva **sus** datos (sede, servicio, profesional, fecha y hora), ya
  comprobados con la agenda. En este orden: el hueco que tocó el usuario en
  este turno (gana también al `hueco` que pase el modelo), el `hueco` que pasa
  el modelo (si ya no está en la lista o ya ha empezado: error y sin botón),
  el hueco de esa fecha y hora (en su sede) y la propuesta pendiente (sin
  caducar; con otro servicio, solo si el modelo dice su fecha y su hora).
- Lo que el modelo mande distinto (otro servicio, otro profesional, otra
  hora…) **no se usa**: vuelve en `descartado` para que lo sepa. El servicio
  equivocado del modelo nunca gana al hueco que eligió la persona.
- Si nada de eso encaja pero el chat tiene huecos o una propuesta de **otro**
  servicio en esa sede (y su última búsqueda de huecos no fue del que pide),
  es un error para el modelo («servicio_id … no coincide con el hueco
  elegido…»): nunca se pone en silencio su servicio. Si de verdad quiere otro
  servicio, busca antes sus huecos.
- Los huecos y las propuestas que ya han empezado no cuentan: nunca un botón
  con una fecha pasada.
- Si no hay hueco ni propuesta, se comprueba lo que manda el modelo: la sede
  existe y acepta reservas, ofrece ese servicio, el profesional lo hace allí
  (si no, se quita y se le dice), y la fecha y la hora son válidas y no han
  pasado. Si algo no cuadra, **no hay botón**: la herramienta devuelve un
  error.
- La app no recibe el extra ni la tarifa elegida (abre con la primera tarifa
  del servicio). Si la propuesta tiene extra o una tarifa distinta, el texto
  del botón lo dice («Pagar con tarjeta (añade el extra en la app)», «… (elige
  la tarifa en la app)») y el resultado de la herramienta también, para que el
  modelo lo explique.

La pantalla `sede` también comprueba que la sede existe.

El texto del botón nunca promete un cambio: desde el chat no se cambia
ninguna reserva. En las pantallas `reserva`, `sede` y `mis_reservas`, un texto
con «cambiar», «mover», «reprogramar», «aplazar», «modificar», «change»,
«move», «reschedule»… («Cambiar cita a las 12») se sustituye por el de
siempre («Ver mis reservas», «See my bookings»…), y el resumen de la
herramienta lo dice: «abrir mis_reservas (sin el texto «Cambiar cita a las
12»)». En el perfil o en los métodos de pago, «Cambiar…» sí es lo que se hace
allí.

`abrir_en_app` solo **pone un botón**: no abre nada ni cambia ninguna reserva.
Su nota lo dice («di "te dejo un botón para…", nunca "he abierto" ni "he
actualizado"») y el servidor no deja pasar «he actualizado tu reserva» (ver
[Nada se da por hecho sin tarjeta](#nada-se-da-por-hecho-sin-tarjeta)). Lo de
`descartado` lleva el porqué, para que el modelo lo explique: «profesional_id
27: Paula Gomez no trabaja en Demo Centro: trabaja en Demo Playa. El botón va
con Lucia Fernandez (del hueco elegido).», «Marco Ruiz no hace Masaje
relajante en Demo Centro.» o «Marco Ruiz sí hace Corte de pelo en Demo
Centro, pero la hora elegida es con Lucia Fernandez: para ir con Marco Ruiz,
busca sus huecos…».

### El extra

`sugerir_extra` ofrece **un** servicio para justo después, con el mismo
profesional:

- Parte del hueco elegido (`hueco`, o el que tocó en este turno) o de la
  propuesta pendiente: sede, servicio, profesional, día y hora salen de ahí, no
  de lo que escriba el modelo (lo distinto vuelve en `descartado`). Sin hueco
  ni propuesta, usa `sede_id`, `servicio_id` y `profesional_id`.
- Con hueco o propuesta, solo ofrece uno que **cabe**: lo comprueba con la
  agenda (`buscar_huecos` con el extra seguido, ese día y a esa hora). Prueba
  los tres mejores.
- Si no hay ninguno, el resumen de la herramienta dice por qué y con qué
  datos: «extra: ninguno (sin hueco después) · sede 5, servicio 192,
  profesional 25». Los motivos: ya lleva un extra, el profesional no hace
  otros servicios allí, ninguno encaja (precio, duración o categoría) o no hay
  hueco después.
- Con `pedido` (lo que la persona pidió añadir: «y un corte justo después»),
  busca ese servicio en la sede, con palabras enteras («espalda» no es
  «Spa»). Si cabe, lo ofrece con la tarjeta y la etiqueta «Lo has pedido» /
  «You asked for it». Si el profesional no lo hace, no cabe o la hora ya lleva
  un extra (solo cabe uno por reserva), la nota dice que se reserva aparte y
  que le ofrezca huecos (nunca que no está disponible). Si ya va en esa hora,
  que siga con la reserva. Si no está en la sede, que mire su carta con
  `ver_sede`; si puede ser varios, que pregunte cuál.

Las instrucciones dicen que solo ofrezca extras que le haya dado
`sugerir_extra`, con su nombre y su precio, y el servidor comprueba que el
texto no ofrezca añadir algo con un precio que ninguna tarjeta haya ofrecido.

### Huecos reales

`logica/huecos.ts` repite, regla por regla, lo que valida
`AppointmentService.create()`: horario de la sede (tabla o JSON), festivos,
cierres totales y parciales, disponibilidad del profesional, solapes con sus
citas y el **tiempo adicional** de cada servicio. Así el asistente solo ofrece
horas que luego se pueden reservar. Todo se calcula en la **zona horaria de la
sede** (Madrid, Canarias, Bogotá…).

### El día que nombra

El modelo a veces lee «por la mañana» como «mañana» y busca otro día. Por eso
`buscar_huecos` compara `fecha` con el mensaje que la persona **escribió** en
este turno (`diaNombrado`, `logica/tiempo.ts`, con «hoy» en la zona de la
sede). Si el mensaje nombra **un solo día** y `fecha` da otro, se busca el
del mensaje:

- Una franja o una hora no son un día: «Quiero cita el miércoles por la
  tarde» es el miércoles; «Mañana por la mañana», mañana; «Monday morning
  works for me», el lunes. «Por la mañana», «this morning» o «toda la
  mañana» solos no nombran ninguno.
- Un día negado no cuenta: «Hoy no, mañana» es mañana y «Te he pedido el
  miércoles, no el lunes», el miércoles.
- Si no queda claro, no se toca nada y lo decide el modelo: dos días («el
  lunes o el martes»), «el lunes no puedo», «la semana que viene», «los
  sábados», un mes («el 5 de enero»), «el lunes pasado» o un número suelto
  («quiero el 2»). «El día 2» sí es un día: el próximo día 2.
- Solo la primera vez: en cuanto se ha mirado el día del mensaje, el modelo
  puede buscar otros en ese mismo turno («el miércoles no hay; ¿miro el
  jueves?»). Un toque en una tarjeta no tiene mensaje escrito: no se
  comprueba.

El resultado lleva `dia_pedido` (el día que se buscó) y, si se ha corregido,
`fecha_corregida`: «Pediste «mañana» (2026-12-18), pero su mensaje nombra el
miércoles 23 (2026-12-23): se ha buscado ese día. «Por la mañana» o «por la
tarde» dicen la franja, no el día. Contesta con este día.». El resumen de la
herramienta (lo que enseña el panel) lleva lo que pidió el modelo y lo que se
buscó: «huecos Manicura semipermanente en Estudio Aura 2026-12-23: 16:30 ·
fecha «mañana» → 2026-12-23 (el día de su mensaje), sede 3, servicio 1,
profesional —». También cuando no hay huecos o hay un error.

### Reservas

- Pasan por `AppointmentService.create()` con la sesión del cliente: mismas
  validaciones, mismo cobro y mismo aviso al negocio que una reserva hecha a mano.
- Se pagan **en el local** (`CASH`). Para pagar con tarjeta, el asistente pone un
  botón que abre la pantalla de reserva de la app con todo preseleccionado.
- El extra se reserva como una **segunda cita** con el mismo profesional, justo
  después del servicio y su tiempo adicional.
- Cada cita queda en `asistente_reservas` con su **recordatorio**: 24 h antes (o
  2 h antes si la cita es antes). Lo manda un cron cada 5 minutos como
  notificación de la app y por correo.
- El recordatorio **sigue a la cita** (`logica/recordatorio.ts`). Cada pasada
  mira los que tocan según `recordatorioPara`, los de citas que empiezan en
  menos de 24 h (por si se han movido a antes) y, de 50 en 50, los que ya no
  encajan con la hora que su cita tiene ahora (ni 24 h ni 2 h antes): la cita
  se ha movido, aunque sea a más de un día. Eso se compara en SQL, así que
  también cuenta una cita movida a mano en la base de datos. La columna no se
  queda con la hora vieja: se corrige en la siguiente pasada.
- Si se ha movido a más tarde, no sale a la hora vieja: se aplaza a 24 h (o
  2 h) antes de la nueva. Si se ha movido a antes, sale en cuanto toque,
  aunque `recordatorioPara` dijera otra cosa. La regla de 24 h / 2 h se cuenta
  desde el momento de la reserva. Solo se siguen los recordatorios `PENDIENTE`
  (uno `OMITIDO` no vuelve aunque la cita se mueva), y uno que espera su
  reintento no se adelanta.
- El correo del recordatorio va en el idioma de la cuenta y su pie dice por qué
  le llega: «Recibes este correo porque reservaste esta cita con el Asistente
  Bookmy.» (el resto de correos que usan la plantilla `generico.hbs` no
  cambian).
- Antes de enviar un recordatorio, el cron lo **reclama**: lo pasa de
  `PENDIENTE` a `ENVIADO` con un `updateMany` condicional y solo lo envía si
  ha cambiado una fila. Con dos servidores (o dos pasadas a la vez) sale una
  sola vez.
- Lo que cuenta como enviado es el **aviso en la app**
  (`NotificationService.notificarUsuario`, que avisa si no se pudo guardar).
  Si no se puede guardar, el recordatorio vuelve a `PENDIENTE` y se reintenta
  a los **10 minutos** (se aplaza `recordatorioPara`, así no ocupa el lote de
  cada pasada). Si la cita ya ha empezado o no sigue en pie, queda `OMITIDO`.
- El **correo** va después y es best-effort: si falla, queda en el log y no se
  reintenta, para no repetir el aviso de la app.
- Si el proceso muere justo mientras envía, queda `ENVIADO`: puede faltar un
  recordatorio, pero nunca llega dos veces.

### Cancelar una cita con su extra

Una reserva con extra son **dos citas** (el servicio y el extra, seguidas). Lo
que las une está solo en `asistente_reservas` (`es_extra`) y en la
conversación: `ReservasAsistenteService.reservadasJunto` busca la otra con la
misma conversación y el mismo usuario, la marca de extra contraria, creada a
la vez (±2 minutos), activa, en la misma sede, con el mismo profesional y que
empiece hasta 2 horas antes o después. Si no se puede mirar, no pasa nada:
es un aviso, no frena la cancelación.

- `preparar_cancelacion` lo dice: el resultado lleva `reservada_junto_con`
  (servicio, fecha y hora de la otra) y la nota pide decirle, al preguntar,
  que esa otra sigue activa y **no** se cancela con esta, y ofrecerle
  cancelarla después con su propia confirmación. El resumen de la herramienta
  lo enseña: «propuesta p3: cancelar cita 870 (reservada con la de Manicura,
  que sigue)».
- Después de cancelar, `confirmar` devuelve `sigue_reservada` y el servidor
  añade al final del texto, en su idioma: «Tu cita de Manicura semipermanente
  del miércoles 23 a las 11:30 sigue reservada. Si quieres, te la cancelo
  también.» («Your Haircut appointment tomorrow at 10:00 is still booked. If
  you want, I can cancel it too.»). Si el modelo ya dice que sigue (con su
  hora), solo se añade la oferta si falta: «Si quieres, cancelo también esa
  cita.». La nota le pide al modelo confirmar solo esta cancelación, en una
  frase. La frase va también en modo prueba, detrás del aviso de prueba.
- La otra **nunca** se cancela sola: necesita su `preparar_cancelacion` y su
  «sí». Las instrucciones lo dicen («Un servicio y su extra son dos citas:
  cancelar una no cancela la otra, y cada una necesita su propio «sí».»).
- Al cancelar una cita, la lista de sus citas del chat (`contexto.citas`)
  solo pierde esa: las demás siguen con su referencia (antes se vaciaba
  entera). «Cancélala también» lleva antes a `mis_citas` (ver [Herramientas
  obligadas](#herramientas-obligadas)), que la vuelve a leer.

**Cambiar una cita.** Desde el chat una cita no se mueve: cambiarla es
reservar la nueva hora y cancelar la que tiene. Si pide «cámbiamela a las
12», las instrucciones dicen: `mis_citas` y, antes de ofrecer nada,
`buscar_huecos` para ver que esa hora está libre (mismo servicio y negocio);
explicarle que el cambio es reservar esa hora y cancelar la otra, cada cosa
con su «sí»; si la hora no está libre, decirlo y ofrecer las que hay. Nunca
preparar la cancelación sin haberlo explicado. También puede dejarle el botón
de `mis_reservas`, con un texto que no promete ningún cambio (ver [Botón a la
app](#botón-a-la-app)).

### Quién puede usarlo

| Rol | Qué pasa |
|---|---|
| `CLIENT` | Lo usa de verdad, si está encendido para la plataforma y para él. |
| `SUPER_ADMIN` | **Modo prueba** (canal `PRUEBA`), también con el asistente apagado. Su tope diario por usuario cuenta igual y `restantesHoy` le dice cuántos mensajes le quedan. |
| `COMPANY_ADMIN`, `BRANCH_ADMIN`, `EMPLOYEE` | `GET /estado` responde `disponible: false`, `activo: false` y `motivo: "solo_clientes"`. El resto de rutas de la app responde `403` «El Asistente Bookmy es solo para los clientes de la app.» (en inglés si la cuenta está en inglés), sin llamar a la IA ni escribir nada. |

### Modo prueba

El superadmin (desde el panel) habla en **modo prueba**: el asistente hace todo
igual, pero **no crea ni cancela citas de verdad**. El modo prueba funciona
aunque el asistente esté apagado para la plataforma. Cuando «reserva» o
«cancela», la respuesta siempre dice que es una prueba: si el modelo no lo
dice, se añade «Es una prueba: no se ha creado ninguna cita de verdad.» (o
«…cancelado…», en inglés si toca). En las herramientas del mensaje (lo que
enseña el panel) se lee «reserva simulada (prueba)» o «cancelación simulada de
la cita 870 (prueba)».

Un **Confirmar repetido** de algo simulado también lo dice: «Esa reserva ya se
hizo como prueba: no se ha creado ninguna cita de verdad.» / «That booking was
already done as a test: no real appointment was created.» (o «Esa cancelación
ya se hizo como prueba: no se ha cancelado ninguna cita de verdad.»). Si es el
modelo quien intenta `confirmar` otra vez, la nota de `ya_hecha` le dice que
fue en modo prueba y que lo diga (ver [Un turno a la vez](#un-turno-a-la-vez)).

### Un turno a la vez

Cada conversación responde **un mensaje a la vez**. El turno se reclama con un
cerrojo optimista: solo gana quien leyó los `turnos` y el `contexto` que siguen
guardados, y deja una marca con caducidad (`enCurso`, 2 minutos) en el
`contexto`. Si llega otro mensaje de la misma conversación mientras tanto (por
ejemplo, un doble toque en **Confirmar**), recibe **`409`** con «Todavía estoy
con tu mensaje anterior. Espera un momento y vuelve a intentarlo.» (en inglés
si el usuario habla en inglés). La app **nunca lo reenvía sola**: el usuario lo
vuelve a intentar.

- Si el turno falla a mitad, se suelta: solo se quita la marca de lo que ya
  estaba guardado. Lo que el turno cambió y nadie llegó a ver (por ejemplo, una
  propuesta nueva) se descarta, así nada se confirma sin que el usuario haya
  visto su resumen. Si el proceso muere, la marca caduca sola y la conversación
  no se queda bloqueada.
- `confirmar` **gasta y guarda** la propuesta **antes** de reservar o cancelar:
  la misma referencia no se ejecuta dos veces, aunque el turno se corte
  después. Si no se puede guardar, no se ejecuta.
- Lo ejecutado se recuerda (`contexto.ultimaEjecutada`: referencia, tipo,
  turno y su tarjeta) y se guarda en cuanto se hace. Si vuelve a llegar el
  **Confirmar** de esa misma referencia (un doble toque que entra después, o
  el botón de una tarjeta vieja), se contesta **sin el modelo** y sin volver a
  reservar ni cancelar: «Esa reserva ya está hecha.» / «That booking is
  already done.» (o «Esa cita ya está cancelada.»), con la tarjeta
  `confirmada` o `cancelada` otra vez, en el idioma de la conversación. Si
  lo ejecutado era de prueba, el texto lo dice: «Esa reserva ya se hizo como
  prueba: no se ha creado ninguna cita de verdad.». Si el modelo intenta
  `confirmar` esa referencia, la herramienta le dice que ya está hecha
  (`ya_hecha`; en modo prueba, que fue una prueba y que lo diga). Ese
  mensaje no gasta el tope del día (ver [Gasto y privacidad](#gasto-y-privacidad)).
- Un turno que se pasa de su marca ya no puede escribir en cuanto otro reclama
  la conversación, y el que reclama nunca pisa con una copia vieja lo que el
  anterior guardó (por ejemplo, una propuesta ya gastada): si el `contexto`
  cambió desde que lo leyó, recibe `409`.

### Tiempo de un turno

Pasados **45 s** desde que llegó el mensaje, el turno no empieza otra llamada
al modelo: cierra con **todas** las tarjetas que ya tiene y un texto fijo (en
español o en inglés) que encaja con lo que pasó:

- Con una reserva o cancelación hecha, primero lo dice: «¡Hecho! Tu reserva
  está confirmada. Si falta algo, escríbeme y sigo.». Nunca un texto que suene
  a fallo encima de una reserva hecha.
- Si el **Confirmar** del botón no salió: «No he podido hacer la reserva.
  Escríbeme y te busco otra hora.» (o «No he podido cancelar la cita…»).
- Si no: «Esto me está llevando demasiado tiempo, así que paro aquí. Si falta
  algo, escríbeme y sigo.».

Una reserva hecha (`confirmada`) nunca se pierde. Con la última llamada (hasta
30 s) y sus herramientas, el peor caso ronda los **90 s**; la app espera hasta
**100 s**.

## Endpoints

Todos exigen sesión (`Authorization: Bearer <token>`).

| Método | Ruta | Para qué |
|---|---|---|
| `GET` | `/asistente-bookmy/estado` | ¿Se enseña? `disponible` (plataforma + proveedor) y `activo` (el del usuario). Trae `nombre`, `saludo`, `sugerencias` y `motivo`: `apagado`, `sin_proveedor`, `solo_clientes` o `null`. |
| `PUT` | `/asistente-bookmy/preferencia` | `{ "activo": true }` — el interruptor de la app. |
| `GET` | `/asistente-bookmy/conversacion` | Conversación abierta (últimos 60 mensajes con tarjetas). |
| `POST` | `/asistente-bookmy/conversacion/nueva` | Empezar de cero (botón ↻). |
| `POST` | `/asistente-bookmy/chat` | Mandar un mensaje. |
| `GET/PUT` | `/asistente-bookmy/admin/config` | Superadmin: configuración. |
| `GET` | `/asistente-bookmy/admin/resumen?dias=7` | Superadmin: uso, reservas, tokens, serie diaria. |
| `GET` | `/asistente-bookmy/admin/conversaciones` | Superadmin: listado (`pagina`, `limite`, `canal`, `q`). |
| `GET` | `/asistente-bookmy/admin/conversaciones/:id` | Superadmin: una conversación con tarjetas y herramientas. |

### `POST /asistente-bookmy/chat`

```json
{
  "texto": "A las 16:30 con Andrea",
  "conversacionId": "9b1c…",
  "accion": { "tipo": "elegir_hueco", "ref": "h1" },
  "ubicacion": { "lat": 36.72, "lng": -4.42 }
}
```

- `texto` (obligatorio, máx. 1000): lo que se ve en el chat como mensaje del usuario.
- `conversacionId`: el de la respuesta anterior. Sin él, empieza otra conversación.
- `accion`: lo que tocó en una tarjeta. Tipos: `elegir_hueco` (`ref` h…),
  `elegir_opcion` (`ref` o…), `aceptar_extra` (`servicioId`), `rechazar_extra`,
  `confirmar` (`ref` p…), `cancelar_cita` (`ref` c…).
- `ubicacion`: opcional; ordena los negocios por cercanía.

Respuesta:

```json
{
  "conversacionId": "9b1c…",
  "mensaje": {
    "id": 128,
    "rol": "assistant",
    "texto": "¡Hecho! La última vez te encantó el tratamiento de parafina. ¿Te lo añado por 8 €?",
    "tarjetas": [
      { "tipo": "extra", "servicioId": 41, "servicio": "Tratamiento de parafina", "precio": "+8 €",
        "duracion": "20 min", "motivo": "historial", "etiqueta": "Sugerencia según tu historial" }
    ],
    "createdAt": "2026-11-23T20:31:05.000Z"
  },
  "modoPrueba": false,
  "restantesHoy": 74
}
```

`restantesHoy` es siempre un número: los mensajes que le quedan hoy con su
tope por usuario (también al superadmin en modo prueba).

Errores: `403` asistente apagado (plataforma o usuario) o el rol no es
`CLIENT` ni `SUPER_ADMIN` (en el idioma de la cuenta) · `409` aún se está
respondiendo el mensaje anterior de esa conversación (no reenviar solo; el
mensaje va en el idioma del usuario) · `429` más de 12 mensajes por minuto ·
`400` validación. Un turno puede tardar hasta unos 90 s.

El `429` dice lo que de verdad falta para poder escribir: lo que le queda al
**bloqueo** (`timeToBlockExpire`), no a la ventana del contador. La cabecera
`Retry-After` la pone la librería con ese valor (el guard solo la pone si
falta) y el cuerpo trae los mismos segundos en `retryAfterSeconds` y el aviso
en el idioma de la cuenta: «Vas muy rápido. Espera 61 segundos y vuelve a
escribir.» / «You're going too fast. Wait 61 seconds and write again.». Ni la
app ni el panel reintentan solos: el usuario vuelve a escribir o pulsa
**Reintentar**.

**Un `429` antes de los 12 mensajes.** En una prueba, un usuario recibió el
`429` con 10 mensajes en el último minuto. No es el código del asistente (el
tope, el guard y su clave por usuario están bien): es un fallo de
`@nestjs/throttler` 6.5.0 con el almacén en memoria
(`ThrottlerStorageService`). Cada mensaje programa un temporizador que lo
descuenta al minuto, y esos temporizadores se guardan por **nombre** del
límite (`default`), no por clave. Cuando a **cualquier** clave de ese almacén
(otro usuario u otra ruta) se le acaba un bloqueo (`resetBlockdRequest`), la
librería borra los temporizadores de **todas** (`clearExpirationTimes`): los
mensajes que ya contaban a los demás no se descuentan nunca y se suman a los
nuevos, hasta que esa clave se bloquea y se suelta. Se ve sin servidor con un
script que llama a la librería: después de soltarse el bloqueo de otro
usuario, sus aciertos siguen contando pasado el minuto. No se ha tocado
(`node_modules` no se cambia): el arreglo es un almacén propio que guarde los
tiempos de cada clave (pasado como `storage` en `ThrottlerModule.forRoot`) o
una versión de la librería que lo corrija. El fallo es el mismo en los demás
límites del backend que usan esta librería (login, OTP, SMS, el asistente de
voz…).

### Tarjetas

| `tipo` | Qué pinta la app | Botones → lo que manda |
|---|---|---|
| `cliente` | Etiqueta «Cliente habitual · 14 visitas» | — |
| `opciones` | Lista de servicio + negocio | Tocar una → `elegir_opcion` |
| `sede` | Ficha del negocio y algunos servicios | — |
| `huecos` | Chips de hora | Tocar uno → `elegir_hueco` |
| `extra` | «Sugerencia según tu historial» (o «Lo has pedido» si lo pidió él) | Sí → `aceptar_extra` · No → `rechazar_extra` |
| `resumen` | Resumen con total y forma de pago | **Confirmar** → `confirmar` · Cambiar → texto |
| `confirmada` | Reserva hecha (o simulada en prueba) | — |
| `citas` | Próximas citas (`estado` es un texto para leer: «Confirmada», «Pendiente» / «Confirmed», «Pending»…, no el enum) | Cancelar → `cancelar_cita` |
| `cancelacion` / `cancelada` | Cancelación pendiente / hecha | Sí → `confirmar` |
| `accion` | Botón a una pantalla de la app | Abre `pantalla` con `params` |
| `aviso` | Texto informativo | — |

Pantallas de `accion`: `reserva` (`sedeId`, `servicioId`, opcional
`profesionalId`, `fecha` YYYY-MM-DD, `hora` HH:mm), `sede`, `mis_reservas`,
`perfil`, `notificaciones`, `metodos_pago`. Los `params` de `reserva` salen del
hueco o la propuesta del chat, o se comprueban en la base de datos (ver
[Botón a la app](#botón-a-la-app)). El `texto` del botón puede llevar detrás lo
que falta por elegir en la app («(añade el extra en la app)»).

### Textos en el idioma de la app

Los textos fijos del backend salen en español o en inglés: el idioma del
perfil del chat o, antes de tenerlo, el de la cuenta (`user_data.idioma`; si no
se puede leer, español). Son: el `403`, el `409`, el `429`, los textos de las
tarjetas (botones de `accion`, `estado` de `citas`, «Pagas en el local»,
horario de la sede, distancias) y el recordatorio.

Los textos fijos **de un mensaje** del chat (el tope del día, «sin modelo», el
corte por tiempo, la respuesta a un **Confirmar** repetido) van en el idioma
en que escribe el usuario si se ve claro (`idiomaClaro`: «When is my next
appointment?» es inglés; «ok», «thanks» o «Confirmar» no dicen nada). Si no,
en el del último mensaje que escribió claro (`idiomaEscrito`, en la memoria
del chat) y, si aún no hay ninguno, en el de la app. El texto de un toque en
una tarjeta no cuenta como escrito por él. Con el historial ya leído (el
texto vacío, el corte por tiempo), a falta de `idiomaEscrito` vale el de la
última respuesta clara (ver [Cómo funciona](#cómo-funciona)). El texto que
sustituye una afirmación sin respaldo, el aviso de modo prueba y la frase de
la cita que sigue reservada van en el idioma del texto del modelo, que
contesta en el del usuario: nunca dos idiomas en el mismo mensaje.

`GET /estado` (y la respuesta de `PUT /preferencia`) trae `saludo` y
`sugerencias` en el idioma de la cuenta **solo si siguen siendo los de
fábrica** (los de la migración, también los de su primera versión, y los de
`SUGERENCIAS_POR_DEFECTO`): a una cuenta en inglés le llegan en inglés. Lo que
el panel haya escrito llega tal cual se guardó, sin traducir. Sin cambios en la
base de datos.

## Configuración del panel

`PUT /asistente-bookmy/admin/config` (todo opcional):

| Campo | Límites |
|---|---|
| `topeUsuarioDia` | De 1 a 1000. |
| `topeDiario` | De 1 a 1.000.000. |
| `diasRetencion` | De 7 a 3650. El borrado de cada noche nunca usa menos de 7, aunque la fila tenga otro valor. |
| `modelo` | `null` o vacío = el modelo por defecto. Si no, el id del modelo, recortado: empieza por letra o número y sigue con letras, números o `. _ : / -` (sin espacios, 80 caracteres como mucho). |

El modelo que se usa: el del panel; si no hay, `ASISTENTE_BOOKMY_MODEL`; si
tampoco, el del proveedor (`ANTHROPIC_MODEL` / `OPENAI_MODEL`, o su valor por
defecto).

`GET /asistente-bookmy/admin/config` trae `proveedor: { nombre, modelo,
claveConfigurada }`. `proveedor.modelo` es el modelo que de verdad se usa
cuando el campo del panel está vacío: `ASISTENTE_BOOKMY_MODEL` si está; si no,
el del proveedor (`ANTHROPIC_MODEL`, o `claude-sonnet-5`; `OPENAI_MODEL`, o
`gpt-4o-mini`).

## Puesta en marcha

1. Variables de entorno (ver `.env.example`): **una** clave de IA
   (`ANTHROPIC_API_KEY` u `OPENAI_API_KEY`) y, si hay las dos, `LLM_PROVIDER`.
   Opcional: `ASISTENTE_BOOKMY_MODEL`. Ojo: `LLM_PROVIDER` también lo usa el
   asistente de voz; si lo cambias, cambian los dos.
2. Migración `20261123200000_asistente_bookmy`, **a mano**, antes de desplegar
   el código. **No** ejecutes `npx prisma migrate deploy` ni
   `npm run start:prod:migrated` desde una máquina cuyo `.env` apunte a
   producción: la CLI de Prisma lee `DATABASE_URL` de `.env`, y el historial de
   producción (`_prisma_migrations`) tiene migraciones que no están en este
   repo, así que `migrate deploy` no sirve allí. En producción:
   1. Haz una copia de seguridad de la base de datos.
   2. Desde la carpeta del backend, con el `.env` de producción, ensaya:
      `bash scripts/aplicar-migraciones-pendientes.sh`. No toca nada: dice qué
      migraciones faltan y avisa si algún objeto de una pendiente ya existe.
   3. Aplica: `APLICAR=si bash scripts/aplicar-migraciones-pendientes.sh`.
      Cada migración va en una sola transacción junto con su fila en
      `_prisma_migrations` (con el SHA-256 de su `migration.sql`): o entra
      entera o no entra nada. Se puede repetir; lo ya aplicado se salta.

   El script lleva también `20261211120000_platino_y_centro_documental`
   (Bookmy Platino), que viaja en la misma rama: sin ella, todo lo que lea la
   tabla `empresas` falla, porque el código de esa rama pide la columna
   `platino`.

   Sin el script, lo mismo a mano: ejecuta el `migration.sql` en una sola
   transacción (`psql "<url>" -v ON_ERROR_STOP=1 --single-transaction -f
   migration.sql`) y apunta la fila en `_prisma_migrations` (`id` = un UUID
   nuevo, `migration_name`, `checksum` = el SHA-256 en hexadecimal del
   archivo, `applied_steps_count` = 1, `started_at` y `finished_at` = ahora).

   En una base local o de desarrollo, lo mismo con `psql`. Usa `migrate deploy`
   solo si esa base tiene su historial completo, y siempre con
   `DATABASE_URL=…` en la misma línea.

   Si una base ya la tenía apuntada con una versión anterior de
   `migration.sql` (los textos de fábrica cambiaron después), no se vuelve a
   ejecutar: basta con poner en su fila el SHA-256 del archivo de ahora
   (`UPDATE _prisma_migrations SET checksum = '<sha256>' WHERE migration_name
   = '20261123200000_asistente_bookmy';`) y cambiar los textos desde el panel
   si se quieren los nuevos.
3. Para la plataforma, el asistente nace **encendido**. Se apaga desde el
   panel (Asistente Bookmy → Configuración) o desde la base de datos
   (`asistente_bookmy_config.activo`). Para cada usuario nace **apagado** hasta
   que lo activa en la app.
4. La fila de configuración que crea la migración trae textos de varios
   sectores, los mismos que `SALUDO_POR_DEFECTO` y `SUGERENCIAS_POR_DEFECTO`
   (`servicios/config.service.ts`):
   - Saludo: «¡Hola! Soy tu Asistente Bookmy. Dime qué quieres reservar y te
     busco hueco.»
   - Botones: «Busca una barbería cerca», «Busco veterinario para mi perro»,
     «¿Cuándo es mi próxima cita?», «Repite mi último servicio».

   Una base creada con la primera versión de esta migración tiene los textos
   viejos (belleza): cámbialos desde el panel o en la fila. A una cuenta en
   inglés le llegan en inglés mientras no se cambien (ver
   [Textos en el idioma de la app](#textos-en-el-idioma-de-la-app)).

## Gasto y privacidad

- Topes: 12 mensajes/minuto por usuario, `topeUsuarioDia` (80) y `topeDiario`
  (5000) para toda la plataforma. Pasado el tope, contesta sin llamar al modelo
  (en el idioma en que escribe o, si no se ve claro, en el último en que
  escribió claro o en el de la app). Sobre el `429` antes de tiempo, ver
  [`POST /chat`](#post-asistente-bookmychat).
  El tope por usuario cuenta también al superadmin en modo prueba; el de la
  plataforma solo cuenta el canal `APP`.
- Los topes diarios vuelven a cero a **medianoche UTC**: en España, a la 1:00
  (2:00 en verano); en Colombia, a las 19:00 del día anterior.
- Un **Confirmar** repetido (el que se contesta sin el modelo) no cuenta para
  ningún tope. Su mensaje queda marcado en las herramientas: «confirmar
  (botón)» con «repetido: no cuenta para el tope del día», que el panel
  enseña. Los topes solo cuentan los mensajes del usuario sin herramientas.
- Instrucciones y herramientas se cachean en Anthropic (prompt caching): cada
  turno paga sobre todo lo nuevo.
- Las conversaciones se borran solas a los `diasRetencion` días (90; nunca
  menos de 7).
- El superadmin puede leer las conversaciones: conviene mencionarlo en la
  política de privacidad de la app.
- Ni el chat (`/asistente-bookmy`) ni el asistente de voz (`/api/assistant`)
  cuentan como actividad del negocio en el panel (`RUTAS_IGNORADAS`).

## Pruebas

`npm test -- asistente-bookmy` corre los specs de la lógica de huecos, horarios,
extra, formato, la confirmación en dos pasos, el ciclo modelo ↔ herramientas,
quién puede usarlo, un turno a la vez (`409`, una sola cita con dos
**Confirmar**, un **Confirmar** repetido que no reserva otra vez, también en
modo prueba, nada que confirmar que el usuario no viera si el turno falla), el
tiempo del turno, las herramientas obligadas (`confirmar` con un «sí» a secas,
`sugerir_extra` al pedir añadir algo, `mis_citas` al preguntar por sus citas, y
lo que se les parece y no lo es), las afirmaciones sin respaldo (acción y
estado, «he preparado» otra cosa con y sin su tarjeta, «he preparado los
detalles de tu reserva», «¿Lo confirmo?» con datos de una reserva, la propuesta
cambiada, huecos en otro día también en inglés, un día sin buscar, otras horas
u otros importes, un botón que no está, una prueba dada por hecha, extra
inventado con precios en pesos y frases que no ofrecen nada, revisión sin
confirmar y texto fijo, y el corpus de 228 frases), la búsqueda (ciudad sin
tildes, cercanía con más de 40 sedes, orden con la distancia que se ve,
servicios sede a sede, un negocio por su nombre, nombres de una sola palabra,
su carta si no tiene lo que pide, el día o la hora que no son el servicio, el
sector dicho de otra forma, un tipo de negocio que también es un nombre, el
nombre en la ciudad, una empresa con varias sedes, las notas de lo que no
hay), las fechas de `buscar_huecos` («viernes», «mañana», «que viene», dos
números, una fecha pasada, una franja detrás del día, el día que nombra el
mensaje), el extra (desde el hueco o la propuesta, que quepa después, lo que
pide la persona, también si la hora ya lleva uno), cancelar una cita
reservada con su extra (`reservadasJunto` y la frase de la que sigue), el
botón a la app (el hueco elegido gana al servicio equivocado del modelo, nada
con fecha pasada, el porqué de lo descartado, un texto que promete un cambio),
la nota de idioma (al final de cada llamada, la de un toque, la de un mensaje
sin idioma claro, el idioma escrito en la memoria), las listas que se juntan
en una frase, el **Confirmar** repetido que no gasta el tope, los textos en
inglés, el `429`, los recordatorios que siguen a la cita (también movida a más
de un día; con el servicio de notificaciones de verdad), las instrucciones y
los límites de la configuración. Todo con dobles en memoria: no tocan la base
de datos.
