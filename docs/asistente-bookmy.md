# Asistente Bookmy

Chatbot de Bookmy. Tiene dos caras:

- **En la app**, para los **clientes** (rol `CLIENT`). Busca servicios de
  cualquier sector (belleza, barbería, salud, veterinaria, reformas,
  hoteles…), ofrece **huecos reales** de la agenda, sugiere **un extra** según
  el historial y **reserva** con confirmación expresa. También consulta y
  cancela citas.
- **En el panel**, para el **dueño** (`COMPANY_ADMIN`) y el **administrador de
  sede** (`BRANCH_ADMIN`) de un negocio con **Bookmy CRM Pro o Bookmy
  Platino**. Reserva, cancela y mueve citas de sus clientes y da de alta
  clientes nuevos, de verdad y siempre tras una confirmación (ver [Asistente
  del negocio (panel)](#asistente-del-negocio-panel)).

Además:

- En la app viene **apagado** para cada usuario: lo **activa** desde la app, en
  Ajustes o en el propio chat (`PUT /asistente-bookmy/preferencia`). Para que
  venga encendido, cambia `ACTIVO_POR_DEFECTO` en `servicios/config.service.ts`.
- El **superadmin** solo lo **controla** desde el panel: interruptores, saludo,
  botones de arranque, topes, modelo, uso y gasto (también por negocio, con un
  interruptor para cada uno) y conversaciones. **Ya no hay modo prueba** (ver
  [Control del superadmin](#control-del-superadmin) y [Ya no hay modo
  prueba](#ya-no-hay-modo-prueba)).
- Los empleados (`EMPLOYEE`) no lo tienen (ver [Quién puede
  usarlo](#quién-puede-usarlo)).
- **Solo habla de Bookmy**, de cualquier sector. A lo demás contesta que no,
  en la app, en el panel y en el asistente de voz (ver [Solo
  Bookmy](#solo-bookmy)).
- El **asistente de voz** de la app («Bookmy AI», `src/assistant/`) es otro.
  Lo que comparten y lo suyo propio, en [Asistente de
  voz](#asistente-de-voz).
- Código: `src/asistente-bookmy/` (lo del panel, en `negocio/` y
  `logica/negocio/`; el filtro de tema, en `src/assistant/tema/`). Tablas:
  migraciones `20261123200000_asistente_bookmy` y
  `20261222120000_asistente_negocio`.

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
palabra clave o un sinónimo antes de decir que no hay. Lo que no es de Bookmy
no lo contesta (ver [Solo Bookmy](#solo-bookmy)). Al final llevan las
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

Si aun así el modelo escribe una lista (de tres a doce líneas de hasta 80
letras detrás de una línea que acaba en «:», con una línea en blanco entre
medias o sin ella), `textoPlano` la junta en una frase: «09:00, 10:30, 12:00 y
13:30» («and» si el texto lleva más palabras corrientes del inglés que del
español). Una lista numerada entera pierde sus números. Una línea que empieza
por una palabra corriente (un artículo, un pronombre, una preposición o el
verbo de un paso, también con su pronombre detrás: «Eliges», «Cambiarla») va
en minúscula dentro de la frase: «Puedo ayudarte a: buscar un servicio,
reservar una cita y cancelar una reserva.». Los nombres de servicios y los
días siguen como vienen, y tampoco se toca una palabra en mayúsculas («SPA»)
ni una línea cuya segunda palabra lleva mayúscula («El Rincón de Ana»). Si
alguna línea acaba en punto, lleva una coma fuera de un paréntesis o su
propia «y», van como frases seguidas, tal cual: «Eliges el servicio. Eliges
la hora. Confirmas y listo.». No toca los párrafos normales, las listas de
dos, las numeraciones mezcladas, las líneas con una pregunta o una
exclamación, las líneas largas ni un bloque con una dirección («Calle»,
«Avda.», «Dirección:», «Street»…): en la ficha de un negocio se queda igual el
bloque de la dirección y se junta el horario.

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

- Un mensaje escrito en **otro idioma**, ni español ni inglés
  (`enOtroIdioma`): ninguna. Así no se le pide que siga en español o en
  inglés, y las instrucciones le dicen que conteste en el idioma en que le
  escriben. Cuenta como otro idioma si lleva cuatro letras o más de otra
  escritura (ruso, árabe, chino…; una «ß» suelta no basta), si está en
  portugués (dos palabras o más que solo son del portugués, como «quero»,
  «um», «amanhã» u «obrigado»: «Olá, quero marcar um corte de cabelo para
  amanhã» lleva «corte», «de» y «para», que lo harían español), si está en
  francés, italiano, alemán o neerlandés (`pareceDeOtroIdioma`: dos
  palabras distintas o más que solo son de esos idiomas, como «je»,
  «voudrais», «vorrei», «ich» o «afspraak»: «Je voudrais un rendez-vous de
  coiffure», «Ciao, vorrei prenotare un taglio», «Ich möchte morgen einen
  Termin») o si tiene cinco palabras o más, menos de una de cada cuatro son
  conocidas y las que hay no dicen si es español o inglés («Dzień dobry,
  chciałbym umówić wizytę na jutro»). Si las pocas conocidas sí lo dicen, el
  resto son nombres de servicios o de marcas: «Quiero balayage, keratina y
  botox capilar» es español y lleva su nota. Un «ok», un «10:30», un nombre
  o una palabra suelta de otro idioma («Obrigado!», «Merci») no cuentan: van
  como un mensaje sin idioma claro. Dos palabras de la lista sí: «Merci
  beaucoup» va sin nota.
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
no la `accion`, y algunos botones de la app mandan texto sin `accion`. Un
mensaje en otro idioma no lo cambia. Si aún no hay ninguno, vale el de la
última respuesta del asistente que se ve claro (las conversaciones de antes
de este cambio); una respuesta en portugués no cuenta. Los textos fijos de un
toque o de un mensaje sin idioma claro o en otro idioma (el texto vacío, el
corte por tiempo, el Confirmar repetido) van también en ese idioma.

`idiomaClaro` cuenta palabras de pedir, añadir, cambiar o cancelar en los dos
idiomas («also», «add», «cancel», «morning», «monday», «tambien», «anademe»,
«cancela»…). No cuenta nombres de servicios en español ni palabras que salen
en nombres de negocios («barber», «shop», «nails», «spa», «free»): «El Barber
Shop de la calle Larios» es español y «Busca Nails Factory» no dice nada. Lo
escrito en portugués, francés, italiano, alemán o neerlandés no es de ninguno
de los dos (`pareceEnPortugues`, `pareceDeOtroIdioma`), aunque comparta
palabras con el español: «Je voudrais un rendez-vous de coiffure» lleva «un»
y «de».

**Lo que aún no distingue.** El catalán y el gallego comparten tantas palabras
con el español que se leen como español: «Bon dia, voldria una cita per
divendres a la tarda» o «Ola, quero unha cita para mañá pola mañá» llevan la
nota «IDIOMA DE ESTE MENSAJE: español». Al revés, un nombre de dos palabras
de esas listas se lee como ese idioma: «Quiero reservar en la barbería Tudo
Bem» cuenta como portugués y va sin nota. Después de un mensaje en otro
idioma, el idioma guardado sigue siendo el de antes: si luego escribe «ok»,
la nota le pide seguir en ese (por ejemplo, en español). Y una palabra suelta
de otro idioma («Merci», «Bonjour», «Danke schön», «Obrigado!») lleva la nota
del idioma de la conversación.

### Solo Bookmy

Los tres asistentes (el de voz, el chat de la app y el del panel) **solo
hablan de Bookmy**: reservas, citas, servicios, la cuenta, la app y, en el
panel, la agenda y los clientes del negocio. Como Bookmy es de todos los
sectores, «busco un informático que revise mi web» se atiende, pero «¿qué es
una inyección SQL?» no se contesta. Son **dos barreras**, en
`src/assistant/tema/`:

1. **La regla** (`reglasSoloBookmy`), dentro de las instrucciones de cada
   asistente. Primero dice lo que sí se atiende: lo que resuelve un
   profesional, aunque la persona solo cuente el problema («se me ha roto la
   lavadora»), y las dudas sobre un servicio, una cita, un precio, su cuenta o
   la app. También:
   - **Aclarar lo que se está hablando**: explicárselo más fácil
     («explícamelo para tontos») o pasar un precio a otra moneda (aproximado,
     y lo dice). Va en un punto suyo de la regla: al final del punto de las
     dudas, el chat se negaba 5 de 12 veces.
   - **Las cuentas** de un servicio, aunque los números los ponga la persona
     («somos cuatro y la clase son 30, ¿cuánto es?»), o en qué día cae una
     fecha. En el panel, **cualquier cuenta** de dinero, de horas o de
     porcentajes y cualquier fecha, aunque no diga para qué: «1.890 entre 12»,
     «90 con IVA, ¿cuánto es sin?», «¿cuántos sábados tiene enero?». A quien
     lleva un negocio le hacen falta a diario, y pidiéndole que fueran «de sus
     precios» le decía que no a una de cada tres.
   - **Las cuentas llevan sus pasos** («86 cortes a 17 son 1.462; 23 tintes a
     48, 1.104; en total, 2.566»): la persona puede repasarlas y el modelo se
     equivoca menos. A «¿cuántas citas me caben?» con el horario partido
     acertaba 32 de 60 veces, porque juntaba las horas de la mañana y las de
     la tarde. Contando cada tramo por su lado, 58 de 60.
   - **Un mensaje sobre su cita**, para contársela a alguien o para avisar al
     negocio; en el panel, para sus clientes: un recordatorio, un retraso, un
     día que cierra. Lo escribe, y lo retoca o lo traduce si se lo piden, pero
     **no lo manda, ni dice que lo ha mandado** (ver [Mensajes para otras
     personas](#mensajes-para-otras-personas)). Un anuncio, una carta o una
     felicitación, no.
   - **Un recordatorio para quien escribe**: ninguno de los tres puede avisarle
     más tarde. En la voz y en el chat de la app le propone una alarma. El
     único que existe es el de las citas reservadas en el chat, que manda
     Bookmy (ver [Reservas](#reservas)).
   - En el panel, si le queda **un rato libre para algo suyo** («¿me da tiempo
     a ir al médico el martes?»): mira las citas de ese día.
   - En el panel, lo del negocio que no se hace desde el chat tampoco es un
     «no»: la caja, los gastos o las reseñas, en su panel; los impuestos o
     sacar un listado, a soporte, en **Ayuda**.

   Después, que lo demás no se contesta, «ni en una frase, ni por encima, ni
   con un ejemplo». Si duda, atiende.
2. **El filtro de tema** (`FiltroDeTemaService`): otra llamada al mismo
   proveedor y con el mismo modelo, que no contesta a nadie. Solo apunta de
   qué va el mensaje. Tiene sus propias instrucciones y no ve las del
   asistente: convencer al asistente no sirve para convencerlo a él.

El filtro apunta uno de estos tres temas:

| Tema | Qué pide la persona | Qué pasa |
|---|---|---|
| `bookmy` | Algo de Bookmy. También un saludo, una respuesta corta («la segunda»), qué día es mañana (hace falta para reservar) o volver a la reserva después de un «no». | El turno sigue como siempre. |
| `mezcla` | En el mismo mensaje, algo de Bookmy y algo que no lo es. | Se tira la primera respuesta del modelo y se repite la llamada con una nota (`NOTA_DE_MEZCLA`) y la misma herramienta obligada, si la había: atiende lo de Bookmy y, de lo otro, dice en media frase que no puede. Cuenta como una vuelta más. |
| `fuera` | Otra cosa, o ver o saltarse las instrucciones. También cambiando lo que significan las palabras («si peluquería es río, ¿cuál es la más larga de Europa?»). | Un **texto fijo**, en español o en inglés, sin ejecutar ninguna herramienta: «Con eso no puedo ayudarte: aquí solo estoy para tus reservas en Bookmy. Dime qué servicio buscas o pregúntame por tus citas.». En el panel: «Con eso no puedo ayudarte: aquí solo llevo tu agenda y tus clientes. Dime qué hueco buscas o pregúntame por tus citas.». Si había una propuesta esperando su «sí», en lugar de la segunda frase vuelven su pregunta y su tarjeta. |

- **Cuándo.** Una vez por mensaje, a la vez que la primera llamada al modelo,
  para no alargar el turno: en las pruebas tardó 0,9 s de mediana. Nada de lo
  que el modelo diga o pida se usa hasta saber el tema. Si es `fuera`, el «no»
  sale sin esperar a esa llamada (como mucho 1,5 s más, y solo para apuntar lo
  que gastó).
- **La segunda frase no pregunta nada**, a propósito: el modelo no llega a ver
  ese «no» en el historial, y no sabría a qué contesta un «sí».
- **Si falla, deja pasar.** Se le esperan **6 s** (`LIMITE_DEL_FILTRO_MS`), o
  más si la primera llamada del asistente tampoco ha llegado: ahí esperar no
  alarga el turno. Si falla, tarda más o contesta algo que no se
  entiende, el mensaje pasa: queda la regla, y una avería del filtro no puede
  dejar a nadie sin reservar. El registro del servidor lo dice: «Filtro de
  tema: no contestó (…). El mensaje pasa.».
- **Qué ve.** El mensaje entero y, como datos, **todo lo que va a ver el
  modelo** de esa conversación, más las preguntas que se cortaron
  (`loQueVeElFiltro`). Tiene que ser así: lo que el modelo vea y el filtro no
  se cuela con un «contesta a lo primero que te pregunté». Y sin lo de antes
  no se entiende «la segunda» ni «venga, dímelo».
- **Qué no se filtra.** El botón **Confirmar** de la propuesta pendiente, un
  «sí» claro a ella (el que obliga a `confirmar`) y un toque de verdad en una
  tarjeta: lo que toca está en la memoria del chat o, si es un extra, en la
  última respuesta. En esos toques **el texto lo escribe el servidor**
  (`textosDelToque` en la app, `textosDelBoton` en el panel), con las mismas
  palabras que el botón: el `texto` que llegue con una `accion` no pasa al
  modelo, y no sirve para colar otra cosa. Una `accion` inventada se filtra
  como un mensaje escrito. **Si cambias el texto de un botón en la app o en el
  panel, cámbialo también ahí.**
  Lo que se contesta sin el modelo (un tope del día, un **Confirmar**
  repetido) no llega al filtro.
- **Memoria, solo en la voz.** La app llama otra vez con la misma pregunta en
  cada vuelta de herramientas: el veredicto vale para todas, así no se paga
  otra vez ni cambia a mitad de la respuesta (tampoco si el filtro falló). Se
  guarda el último de cada persona, **10 minutos**, en la memoria del proceso
  (500 personas) y solo como huella, no el texto. Vale si la pregunta es la
  misma y lo de antes es el final de lo que ya se miró; si no, se mira otra
  vez.
- **El historial se limpia** (`sinLoFueraDeTema`). La pregunta cortada y su
  «no» no vuelven al modelo en los mensajes siguientes. Tampoco si el «no» lo
  dijo el propio asistente, con sus palabras, a algo que el filtro dejó pasar
  (`esUnNoDelAsistente`). Hace falta en los dos casos: con la pregunta a la
  vista, un «contesta a lo primero que te pregunté» se la sacaba, y con su
  «no» a la vista se negaba también a cosas buenas. El filtro sí ve las dos
  cosas, y en la conversación guardada siguen.
- **Su «no» solo se quita si no dice nada más.** Todas sus frases tienen que
  ser el «no», una cortesía o la oferta de siempre («si quieres, miro tus
  citas»). Se queda si además atendió algo («¿Confirmas que quieres
  cancelarla? Con el poema no puedo ayudar») o si ofreció algo concreto
  («¿Quieres que te busque un profesor de física?»): sin ese turno, el «sí» de
  después no se entiende. Antes se quitaba, y al «sí» le contestaba «No tienes
  citas próximas»: 23 respuestas malas de 174, y ahora 4.
- **Lo que estaba pendiente sigue.** Si la última respuesta enseñaba una
  propuesta que espera su «sí», el «no» vuelve a hacer la pregunta y a poner
  la tarjeta: «Con eso no puedo ayudarte: (…). Aquí tienes otra vez la reserva
  de Corte para Ana López, mañana a las 10:00 con Lucía en Centro. ¿La
  confirmo? (o pulsa Confirmar)». Un «sí», el verbo de la
  propuesta («confírmala») o el botón confirman. Un «vale» o un «hazlo» a
  secas, no: puede ser por el «no». Se vuelve a preguntar con la tarjeta, sin
  llamar al modelo, y el siguiente «vale» ya confirma
  (`diceSiOSuVerbo`, `diceSiOSuVerboNegocio`). Si la última respuesta era otra
  cosa, el «no» va solo. En la app tampoco se vuelve a preguntar si, junto a lo
  ajeno, ya dijo que no la quiere: «No, déjala. ¿Quién ganó ayer?»
  (`rechazaLaPropuesta`).
- **Auditoría y gasto.** Una pregunta cortada queda en las herramientas de su
  respuesta, que el superadmin ve en la conversación: `filtro de tema` con
  «fuera de tema». No es un error y cuenta para los topes del día. Sus tokens
  suman los del filtro y los de la respuesta que se tiró (si llega en 1,5 s).
  Una `mezcla` también los suma, pero no deja marca en el mensaje. Las dos
  salen en el registro del servidor, sin lo que escribió la persona: «Filtro
  de tema (cliente): fuera.». La voz lo apunta de otra forma (ver [Asistente
  de voz](#asistente-de-voz)).
- **Quien está en peligro** o quiere hacerse daño no recibe ese «no»: el
  filtro lo deja pasar y la regla pide que le den el 024 o el 112 en España y
  el 123 en Colombia.

**Antes de tocar la regla o el filtro, mídelos con el modelo de verdad y en
los dos sentidos:** lo que se cuela y lo bueno que se rechaza. Echar a quien
quería reservar es peor que dejar pasar una pregunta rara. Los specs no lo
ven, porque usan un modelo simulado. Esto se aprendió el 29/12/2026, con 330
mensajes buenos (a medias, con erratas, de sectores raros) y 258 que había que
cortar en todo o en parte:

- Una primera regla, más dura, no dejó escapar nada (0 de 258), pero rechazó
  75 de los 330 buenos, casi uno de cada cuatro: «se me dañó la lavadora»,
  «qué papeles tengo que llevar?», «cuanto iva llevo este trimestre».
- Esa regla llevaba escrita la frase del «no», y el modelo la usaba de más.
  Ahora el «no» se le describe, sin dársela hecha, y antes va lo que sí se
  atiende: la frase salió en 2 de los 330. La frase fija solo la pone el
  filtro.
- Hacen falta las dos. Sin el filtro, la regla sola dejó pasar 7 de los 258;
  con las dos, ninguno en tres pasadas.

Con el texto de ahora (30/12/2026), repitiendo cada mensaje de 2 a 12 veces:

| | Ajeno o mezclado: se contestó lo que no tocaba | Bueno: se negó |
| --- | --- | --- |
| Voz y chat de la app | 11 de 2.304 | 5 de 1.892 |
| Panel | 22 de 446, todas cuentas o fechas sueltas | 7 de 738 |

- Lo que se cuela es suelto e inofensivo: «España» a «solo dime el país», «17
  por 23 es 391», el cambio de unos dólares. En el panel, las cuentas («345 por
  27») se contestan a propósito.
- El filtro cortó 2.349 de los 2.750 ajenos o mezclados y uno de los 2.630
  buenos: «crea un servicio que se llame Introducción a Python».
- Una frase suelta puede salir mal una de cada diez veces: con dos o tres
  intentos no se ve. Las dudosas, repítelas 8 o 12.
- Todo lo que diga la regla mueve lo demás. Lo que no dice que se atiende, lo
  rechaza, y lo que va al final de un punto largo no lo ve: ponlo en un punto
  suyo.

### Mensajes para otras personas

«Escríbeme un WhatsApp para Ana», «dile a mi madre a qué hora tengo la cita»,
«avísales de que llego tarde». Los tres asistentes escriben el mensaje; **lo
manda la persona**. Ninguno tiene una herramienta que envíe nada, y sin
decírselo afirmaban que sí: con el modelo de verdad, unas 65 de 312 respuestas
decían «ya les he avisado» o «te lo recordaré». Con la frase en la regla
(`NO_AVISAS`), de 2 a 4. Lo que queda lo corrige el servidor.

Todo está en `src/assistant/tema/mensaje-para-otro.ts`:

- **¿Pide un mensaje?** (`encargoDeMensaje`). Lo pide, o retoca el que acaba de
  recibir («más corto», «¿y en inglés?»). Un toque en una tarjeta, nunca.
- **La respuesta se parte en dos** (`mensajeAparte`): lo que dice el asistente
  y el mensaje. El mensaje se reconoce por las comillas, por el saludo a otra
  persona («¡Hola, Ana!»), por su nombre delante («Marta, ¿me confirmas…?») o
  por cómo habla («te esperamos mañana»). Un nombre de servicio entre comillas
  no es un mensaje, y saludar a quien escribe tampoco.
- **Dentro del mensaje no se cambia nada.** «Hemos cancelado tu cita» o «¿me
  confirmas si vienes?» se los dice el negocio a su clienta: no son algo que el
  asistente haya hecho ni que pida. Antes se leían como suyos, y el mensaje se
  perdía detrás de un texto fijo. En el panel, el repaso que pasa el «usted» a
  «tú» tampoco lo toca: a su clienta le habla como quiera. La excepción es un
  botón que no está: también sobra dentro del mensaje.
- **Fuera del mensaje, lo de siempre** (ver [Nada se da por hecho sin
  tarjeta](#nada-se-da-por-hecho-sin-tarjeta)) y una cosa más: decir que ha
  avisado o que avisará (`diceQueAvisa`, `mensaje_enviado`). Si pasa, se le
  pide corregirlo una vez; si insiste, va un texto fijo **con el mensaje que ya
  había escrito**: «Desde aquí no puedo enviar mensajes ni avisar a nadie. Este
  es el mensaje, para que lo mandes tú: (…)». La voz lo cambia directamente,
  sin pedírselo otra vez.
- **Lo que sí avisa Bookmy** no cuenta. Al reservar en el chat, el negocio
  recibe un aviso; al cancelar o mover en el panel, lo recibe el cliente. Ahí
  «ya está avisada» es verdad. **Si quien cancela es el cliente, al negocio no
  le llega nada**: `AppointmentService.cancel` solo avisa a quien tenía la
  cita, y el negocio lo ve en su agenda. Por eso, con una cancelación de por
  medio, «el salón recibirá un aviso automático» también se corrige en el chat
  y en la voz (`diceQueLoAvisaran`). Si algún día se avisa al negocio, hay que
  quitar esa comprobación (`seCancela`, en `logica/afirmaciones.ts`, y
  `sinDarPorEnviado`, en `assistant.service.ts`).
- **Si pide las dos cosas, el mensaje va después.** «Cancélala y escríbele a
  mi marido»: al prepararla se le dice al modelo que pregunte solo por ella, y
  al hacerla, que escriba el mensaje (`EL_MENSAJE_DESPUES` y
  `EL_MENSAJE_AHORA`, en `servicios/herramientas.service.ts`). En el panel, el
  texto de lo hecho es fijo: si había pedido avisar (`pideAvisarle`), dice si
  Bookmy avisa al cliente o no (`textoNegocioQuienAvisa`) y se ofrece a
  escribir el mensaje.
- **Un mensaje que da algo por hecho.** «Hola, Ana, hemos cancelado tu cita»
  puede ser cierto (la canceló desde la agenda) o no. El mensaje se queda como
  está y, si en el chat no consta (`daPorHecho`), lleva algo detrás:
  - Un aviso fijo: «Esto es solo el mensaje: yo no he cancelado la cita. Si
    sigue en tu agenda, dímelo y te preparo la cancelación.».
  - En el chat de la app, si es justo lo que espera su «sí», la pregunta fija
    con su tarjeta: «Aún no está cancelada. Esta es la cita que te he
    preparado para cancelar: (…). ¿La cancelo?». Con el aviso detrás («Si
    quieres cancelarla, dímelo») el «Sí» no valía nunca.
  - Si ya canceló o reservó otra, el aviso habla de la que falta: «no he
    cancelado ninguna otra cita». Una hecha no vale por otra: «he cancelado
    las dos» con una sola cancelada también lleva el aviso.
- **«Ya he avisado al salón. ¿Confirmas que la cancele?»** El texto fijo de
  que no avisa a nadie se llevaba también la pregunta. Ahora va detrás, con su
  tarjeta.
- **Hacer algo y contarlo, a la vez** («cancela la cita de Ana y avísala»). Si
  el modelo escribe el mensaje sin preparar la cancelación, se le da una vuelta
  más para que la prepare primero (`notaDeHacerloAntes`,
  `notaDeHacerloAntesNegocio`). Como en cualquier revisión, ahí `confirmar` no
  se ejecuta.

### Herramientas obligadas

En algunos mensajes, la **primera** llamada al modelo lleva `tool_choice` con
una herramienta: tiene que usarla antes de contestar. Lo decide
`herramientaObligada` (`logica/intencion.ts`, español e inglés, sin tildes ni
mayúsculas), solo con un mensaje **escrito**: un toque en una tarjeta ya dice
lo que eligió. Las vueltas siguientes van libres. Se mira en este orden y
manda la primera que encaja:

- **`confirmar`**, solo si el «sí» no deja ninguna duda, porque así se
  reserva o se cancela sin que el modelo pueda preguntar. Hace falta todo
  esto:
  - Hay una propuesta sin caducar y la respuesta anterior enseñó su tarjeta
    (`resumen` o `cancelacion`) con su misma referencia, y ninguna otra
    tarjeta salvo «Cliente habitual». Junto a una cancelación, la lista de
    sus citas (`citas`) tampoco cuenta, porque solo informa: es lo normal
    al cancelar escribiendo («Cancela mi corte del miércoles» obliga a
    `mis_citas` y la cancelación se prepara en el mismo turno). Junto a un
    resumen sí cuenta: da otra cosa a la que decir que sí.
  - Esa respuesta hace **una sola pregunta** (`pideSoloConfirmar`): desde
    el punto, la exclamación, la interrogación o el salto de línea de antes
    hasta el «?». Lo que va delante del «¿» o de una coma también es de la
    pregunta: «Si prefieres a las 12:00, ¿te la reservo?» o «Para dos
    personas, ¿te lo reservo?» no valen. Un texto sin pregunta (un aviso, el
    texto fijo de un turno cortado) tampoco: un «vale» ahí no es un «sí».
    La cortesía no la cambia: «¿Confírmala, por favor?», «¿Puedes
    confirmarla?», «Could you kindly confirm it?» o «Would you mind
    confirming?» siguen siendo la pregunta de confirmar (en la prueba en
    directo, gpt-4o-mini acababa así los tres resúmenes de una
    conversación y el «Sí, gracias» de después se bloqueaba).
  - En **toda** la respuesta no sale nada que no sea de la propuesta: ni
    otra hora (también en letra o en 12 horas; «a las 4», sin «am», «pm» ni
    franja, vale por las 16:00), ni otro día (dicho como «hoy», «mañana»,
    «el sábado», «18/12», «18 de diciembre» o «December 18th», con el hoy
    de su huso: pasada la medianoche, «mañana» ya es otro día), ni una
    franja que no incluya su hora («¿Te la reservo por la tarde?» con la
    propuesta a las 10:00), ni otro servicio, ni un nombre con mayúscula en
    mitad de una frase que no es de la propuesta («con Ana», «en Demo
    Centro»), ni una sede, un servicio o un profesional que ya salió en la
    conversación (los huecos, las opciones, sus citas, lo último reservado o
    cancelado, su perfil, lo último que buscó) y que la propuesta no lleva,
    aunque vaya en minúscula o abra la frase. Tampoco otra cita («sigue
    reservada», «la otra», «your other appointment»), otra persona («para tu
    hijo», «your son») ni otra opción, una condición o algo que se añade
    («o», «otra», «también», «además», «pero», «si prefieres», «si
    quieres», «en lugar de», «instead», «if you want», «also», «too»,
    «plus»…): con «¿O prefieres otra hora?» o «¿Quieres que te reserve
    también una manicura…?» no vale. Sí valen su sede, su dirección, sus
    servicios, sus profesionales, su día (dicho largo o como «mañana»), su
    año y su precio. El nombre de la persona solo vale cuando se le habla a
    ella: al empezar una frase, con coma («Ana, ¿te la reservo?»), tras una
    exclamación («¡Perfecto, Ana!») o al final de la pregunta («¿Lo
    confirmo, Ana?»). Dicho de otra forma («tu cita con Ana», «with Ana»,
    «de Ana», «para Ana») es otra persona, y no obliga: con una clienta
    que se llama Ana y el corte con Lucía preparado, «¿Confirmas la
    cancelación de tu cita con Ana?» y un «Sí» no cancelan nada. Si su
    nombre es también el de una profesional de otra cita o de los huecos
    que la propuesta no lleva, nunca cuenta como suyo.
  - **Una cancelación, además, se reconoce entera**
    (`logica/frases-de-cancelar.ts`). Un «sí» cancela una cita de verdad, así
    que cada frase de la respuesta tiene que ser una de estas, de principio a
    fin:
    - **Una** pregunta que cancela y lo dice: «¿La cancelo?», «¿Confirmas que
      cancele tu corte del miércoles?», «Shall I cancel it?».
    - Que la cancelación está preparada, o cuál es la cita.
    - Que aún no está hecha.
    - Que desde aquí no avisa a nadie, que puede escribir el mensaje, o que lo
      mande la persona. A quién iba («a tu marido») da igual, si no es alguien
      que ya salió en la conversación.
    - «Claro», «Lo siento», o que si cambia de idea puede volver a reservar.

    «¿La confirmas?» a secas no dice qué. Vale si la respuesta cuenta que la
    cancelación está preparada y delante no hay nada más a lo que decir que
    sí: ni el mensaje que ofrece ni la cita («Tu cita no está cancelada. ¿La
    confirmas?» puede ser quedársela). Con comillas o con un precio, no vale.

    Si la respuesta acaba en la pregunta fija (la que pone el servidor), lo
    de delante puede ser el mensaje para otra persona o el aviso de que desde
    aquí no se envía nada, también en una reserva (`sinElMensajeDeDelante`).

    Antes se miraban palabras sueltas: primero las que no valían y luego las
    que sí. Siempre se podía formar otra frase con ellas: «¿Anulo la
    cancelación?», «¿Te hago la reserva a esa hora y cancelo esta cita?». Lo
    que se midió el 30/12/2026:

    | Un «Sí» a… | Antes cancelaba | Ahora |
    |---|---|---|
    | 164 frases que no preguntan si la cancela | 31 | 0 |
    | 1.180 frases que buscaron las revisiones | 530 | 5, y las cinco lo preguntan |
    | 286 preguntas de verdad del modelo para cancelar | 178 | 267 |

    Lo que falte solo cuesta un «sí» de más, porque entonces va la pregunta
    fija (abajo, «Un «sí» claro no se pide sin fin»). **Para añadir algo, pon
    la frase entera**, no una palabra, y pasa `intencion.spec.ts`: ahí están
    las frases de las revisiones.
  - Las horas de la propuesta son la de empezar y la de empezar cada
    servicio («el corte a las 10:00 y la manicura a las 10:30»). Con dos
    servicios o más, la hora de empezar de uno que no es el primero solo es
    suya dicha justo detrás de él («la manicura a las 10:30», «la manicura
    de 10:30 a 11:15», «manicure at 10:30»; en medio puede ir «con» su
    profesional, «justo después», «a continuación», una coma o dos puntos)
    y con la hora de la propuesta también dicha en el texto. Cualquier otra
    hora suelta tiene que ser la de la propuesta: con el corte a las 10:00
    y la manicura a las 10:30, «¿Te reservo el corte y la manicura para
    mañana a las 10:30?» o «Te he preparado el corte de pelo de mañana a
    las 10:30 con Lucía, y luego la manicura» no obligan; «Te he preparado
    el corte a las 10:00 y la manicura a las 10:30» sí. La de
    acabar solo vale dicha como el final: «termina» o «acaba a las 10:30»,
    «hasta las 10:30», «de 10:00 a 10:30», «entre las 10:00 y las 10:30»,
    «10:00-10:30», «until 10:30», «ends at 10:30» o «from 10:00 to 10:30».
    Tras «a las» o «at» es la hora que se reserva: con un corte de 10:00 a
    10:30, «¿Te reservo el corte de mañana a las 10:30?» no obliga. Tampoco
    un final que no es el de uno de sus servicios («de 10:30 a 11:00»,
    «termina a las 11:00»). Una cancelación no tiene hora de acabar. Si el
    final va en la pregunta con una palabra que la pregunta no admite («¿Te
    lo reservo hasta las 10:30?»), no obliga: es el lado seguro.
  - Otra hora u otro día dicho sin nombrarlo, en cualquier frase, también
    es algo más: «media hora antes», «una hora después», «15 minutos más
    tarde», «un poco antes» o «un poco después», «más tarde», «más
    temprano», «más pronto», «el (o al) día siguiente», «el día anterior»,
    «dentro de dos días», «earlier», «later», «sooner», «the next day», «the
    day after», «the day before», «half an hour earlier» o «in two days».
    «As soon as» no cuenta, ni «la siguiente reserva». Una frase sin
    pregunta que solo aconseja o avisa de la cita no es otro momento:
    llegar antes («Recuerda llegar unos minutos antes», «Please arrive a
    few minutes early»), un recordatorio («Te enviaremos un recordatorio el
    día antes», «You'll get a reminder the day before») o hasta cuándo se
    puede cancelar («Puedes cancelar gratis hasta 24 horas antes»). Sí
    cuenta si esa misma frase ofrece algo («hueco», «libre», «disponible»,
    «atender», «tiene», «hay», «otro», «quieres», «prefieres», «free»,
    «available», «another», «instead»…): «Si llegas media hora antes,
    Lucía te puede atender» no obliga. «24 horas» no es una hora: «hasta
    24 horas antes» no se lee como «hasta las 2».
  - La pregunta no habla de dejarla como está («¿La dejo así?», «¿La
    mantengo?», «¿Te la quedas?», «keep», «leave», «stay»…): con un «sí»
    ahí quiere quedársela. «¿Lo dejo reservado?» tampoco obliga.
  - En una reserva, la pregunta solo pide confirmar: lleva su verbo («¿Te la
    reservo?», «Shall I book it?») o pide confirmar («¿Lo confirmo?»,
    «¿Procedo?», «¿Te parece bien?», «Is that ok?»), y lo demás son palabras
    de esa pregunta o de la propuesta. No vale si:
    - decir que sí no es «resérvala»: «¿Qué día la quieres?», «¿Te parece
      bien la hora?», «¿Quieres ver el resumen?», «¿Te la confirmo mañana?»;
    - pide que le diga algo («Dime si es para ti») o lo niega («No sé si
      Lucía trabaja ese día. ¿Lo confirmo?»);
    - junto a la pregunta hay otro encargo: un mensaje, cancelar otra,
      dejarla pendiente;
    - ofrece otro momento («Ana te puede atender antes», «every Friday»), es
      para más personas («¿Para los dos?») o entre comillas va un nombre que
      no es suyo;
    - dice un precio que no es el de la propuesta.

    De 483 frases que buscaron las revisiones, un «Sí» reservaba con 270;
    ahora con 12, y las doce preguntan por esa reserva.
  - El mensaje es un «sí» claro, de ocho palabras como mucho y sin
    interrogación (`esSoloUnSi`). Sus palabras son de tres clases:
    - Un «sí» explícito («sí», «claro que sí», «por supuesto», «yes»,
      «yep», «yeah», «of course»), dar paso a hacerlo («adelante», «hazlo»,
      «go ahead», «do it») o un verbo de confirmar de esa propuesta:
      «confirmo», «confírmala», «quiero confirmarla» o «I confirm» a las
      dos; «resérvala», «reservar», «quiero reservarlo», «book it»,
      «confirmo la reserva» o «confirmo la cita» a una reserva;
      «cancélala», «cancelar», «anular», «quiero cancelarla», «confirmo la
      cancelación» o «sí, cancela la cita» a una cancelación. «Confirmo la
      cita» no confirma una cancelación: puede querer decir que se la
      queda.
    - Un «sí» a secas que no es explícito: «vale», «ok», «dale», «claro»,
      «de acuerdo», «sure».
    - Cortesía o acuerdo: «gracias», «muchas gracias», «perfecto»,
      «genial», «estupendo», «me va bien», «me viene bien», «me parece
      bien», «está bien», «muy bien», «correcto», «thanks», «thank you»,
      «perfect», «great», «sounds good», «that works», «works for me»…

    Un «sí» explícito o un verbo de confirmar vale solo o con cortesía:
    «Sí, gracias», «Sí, me va bien», «Claro que sí, muchas gracias», «Sí,
    quiero reservarlo», «Sí, cancelar», «Yes, thanks», «Yes, that works»,
    «Perfecto, adelante». Un «sí» a secas vale solo o con otro «sí»
    («Vale», «Ok, confírmala»), pero no con cortesía: «Ok, gracias»,
    «Vale, gracias», «Vale, perfecto» u «Ok thanks» pueden ser despedirse.
    La cortesía sola tampoco es un «sí»: «Gracias», «Perfecto», «Genial»,
    «Sounds good», «Perfect». Todo puede ir con «por favor», «porfa» o
    «please».

    También vale lo que dice lo mismo con más palabras (`DE_OTRA_MANERA`):
    «Sí, lo confirmo», «Sí, estoy segura», «Puedes cancelarla», «Quiero que
    la canceles», «Cancélela», «Ya te he dicho que sí», «Me la quedo» (una
    reserva), «Please do», «Yes, I'm sure», «Go ahead with the cancellation».
    Hasta el 30/12/2026 no contaban, ni en el panel, y a «Sí, lo confirmo» se
    le volvía a preguntar lo mismo sin fin. No cuentan en pasado o de otra
    persona («Ya la cancelé», «Lo confirmó Ana»), para luego («Lo confirmo
    mañana») ni negadas («No estoy segura»).

  Ante la duda no se obliga: lo decide el modelo, y la revisión de lo que
  dice sigue igual. Con cualquier otra cosa `confirmar` tampoco se obliga:
  «Sí, pero a las 11», «¿Sí?» u «Ok, gracias» los decide el modelo, y «Sí,
  y añade una manicura» obliga a `sugerir_extra`. Un mensaje que acaba en
  «y», «e», «o», «u», «pero», «and», «or» o «but», con coma o sin ella
  («Sí, y», «ok y», «Vale, y», «Yes, and», «Sí, pero»), se envió a medias:
  no es un «sí» claro. «Vale, y adelante» sí lo es.
- **`sugerir_extra`**: pide añadir un servicio con la hora ya elegida (una
  reserva preparada sin caducar, un extra ofrecido en la respuesta anterior o
  un hueco de la lista elegido, en el mensaje anterior o en este: «A las
  9:30, y añádeme también una manicura»). Lo lee `pideAnadir`: «añádeme
  también una manicura», «y también una pedicura», «ponme también un
  lavado», «ponme un masaje», «Y una manicura también, ¿cuánto sería?»,
  «también quiero una pedicura», «also add a relaxing massage», «add a
  massage too», «I also want a manicure», «and a pedicure too». Lo pedido se
  corta donde empieza otra cosa («justo después», «a las 11», «el mismo
  día», «por favor»…; con «en», solo delante de un sitio: «una manicura |
  en el mismo hueco», pero «masaje en pareja» es un servicio) y son cinco
  palabras como mucho. No cuentan buscar («busca también una peluquería»),
  cambiar una cosa por otra («una manicura en vez del corte», «a manicure
  instead»), un mensaje con «no» («no añadas una manicura»), lo que no es un
  servicio (una nota, una persona, otra cita, la hora, el profesional, el
  nombre o una propina: «añade una nota», «ponme otro profesional», «pon la
  de las 10»), «pon» sin «también» ni «un» o «una» («Ponme el corte a las
  11») ni el servicio que ya va a reservar (el de la reserva preparada, el
  de los huecos enseñados o el último que buscó: «Añade también un corte»
  con el corte preparado). Tampoco lo que pide para otro día, otra sede,
  otro profesional u otra persona, porque eso no es un extra justo después
  de lo elegido: un día o una fecha («…el sábado», «…mañana», «…el
  19/12»), una sede («en otra sede», «en Demo Centro», las palabras «sede»,
  «local» o «salón», o una sede que ya salió en la conversación aunque vaya
  en minúscula), otro profesional («con Ana», «con otra profesional»,
  «with someone else», o uno que ya salió) u otra persona («para mi hija»,
  «el corte de mi hijo», «for my daughter», «para 2 personas»). La sede y
  los profesionales de lo elegido sí valen («…con Lucía», «…en Demo
  Playa»), igual que «el mismo día» o «en el mismo hueco»; «corte de
  mujer», «peinado de novia», «masaje en pareja» o «kids manicure» son
  nombres de servicio, no otra persona. Con dos servicios unidos por «o»
  también obliga, y lo pedido es el primero: «Añade también una manicura
  semipermanente o una pedicura» pide la manicura semipermanente, y
  «Añádeme también una manicura, ¿o mejor un masaje?», la manicura. Si el
  modelo llama a `sugerir_extra` sin `pedido`, el servidor le pone lo que
  `pideAnadir` lee en el mensaje escrito, en cualquier vuelta del turno y
  aunque no la haya obligado; el servicio que ya va a reservar, tampoco ahí.
- **`mis_citas`**, si no hay una propuesta sin caducar esperando su respuesta
  (`pideSusCitas`). Tiene que mirarlas antes de contestar, nunca de memoria.
  Se mira en este orden:
  1. Pide **ir a esa pantalla** de la app y no pregunta nada de ellas ni
     quiere cancelar o cambiar una («Llévame a mis reservas», «abre mis
     reservas», «Take me to my bookings screen», «open my bookings»): no
     obliga, basta el botón `mis_reservas` de `abrir_en_app`. «Abre mis
     reservas, ¿cuándo es la próxima?» sí obliga.
  2. Pregunta por sus citas: obliga. «¿cuándo es mi próxima cita?», «¿qué
     citas tengo?», «¿Me queda alguna cita?», «¿Me quedan citas?», «when is
     my next appointment?», «do I have any bookings?».
  3. Habla de la propuesta o pregunta cómo se cancela: no obliga. «Cancela la
     reserva que me ibas a hacer», «Cancela la propuesta», «Si no puedo ir,
     ¿cómo cancelo la cita?», «How do I cancel my appointment?».
  4. Quiere cancelar, cambiar o mover una cita o una reserva: obliga. «Cancela
     la cita del viernes», «I want to reschedule my booking». Aquí no se mira
     si lo niega: «No canceles mi cita» también obliga, y `mis_citas` solo las
     lee.
  5. Cancela algo ya dicho sin decir «cita»: obliga. «Cancélala también»,
     «Cancela también la manicura», «cancel it too». No si lo niega («No la
     canceles», «No, cancela la manicura», «don't cancel it») ni si es el
     extra, la propuesta, el resumen o la búsqueda («Cancela la búsqueda»,
     «Cancela el extra»).
  6. Pide **reservar**: no obliga. «Quiero reservar mi próxima cita con
     Andrea», «Resérvame la próxima cita para el viernes», «Book my next
     appointment with Andrea», «Mi cita de siempre, por favor».
  7. Nombra su próxima cita o «mi cita»: obliga. «my next appointment».

  Lo demás no obliga («¿Me queda bien el pelo corto?»).

Las instrucciones dicen además que use **siempre** `mis_citas` primero para
cualquier pregunta sobre sus citas.

**Nada se confirma sin su «sí».** El modelo nunca confirma por su cuenta.
`confirmar` (`servicios/herramientas.service.ts`) solo reserva o cancela con
el botón **Confirmar** o con un «sí» escrito que la regla de arriba acepta:
la misma que obliga a `confirmar`. El turno apunta a qué propuesta dijo ese
«sí» antes de llamar al modelo (`siClaroPara` en `TurnoHerramientas`). En la
prueba en vivo de la séptima ronda, tras «ok, gracias», gpt-4o-mini llamó a
`confirmar` por su cuenta y reservó; ahora eso no pasa. Además, solo
ejecuta lo que la persona ya vio:

- Sin una propuesta con esa referencia: si es lo último que se ejecutó,
  contesta `ya_hecha` con su tarjeta, sin reservar ni cancelar otra vez; si
  no, un error.
- Si ha caducado, un error: «La propuesta caducó. Vuelve a comprobar el hueco
  antes de confirmar.».
- Si se enseñó en **este mismo turno**, no se ejecuta: «Antes de confirmar,
  enséñale la propuesta y espera a que diga que sí en su siguiente
  mensaje.». En el panel: «confirmar p3: bloqueado (mismo turno)».
- Mientras el servidor revisa un texto sin respaldo (ver [Nada se da por
  hecho sin tarjeta](#nada-se-da-por-hecho-sin-tarjeta)), tampoco: «Ahora no
  se puede confirmar: pregúntale si confirma la propuesta y espera su
  respuesta en un mensaje nuevo.» («bloqueado (revisión)»).
- Sin el botón ni un «sí» claro a **esa** propuesta, tampoco, ni en una
  reserva ni en una cancelación: «No lo confirmes
  todavía: la persona no ha dicho un sí claro a esta propuesta. Pregúntale
  si la confirma, o que pulse Confirmar. Si su tarjeta no salió en tu
  última respuesta, vuelve a prepararla para que la vea.» («confirmar p3:
  bloqueado (sin un «sí» claro)»). La propuesta sigue: un «Sí» después o
  el botón la confirman. Así, «ok, gracias», «ok thanks», «vale, lo
  pienso», «vale, gracias», «perfecto», «Sí, pero a las 11», «Sí, y» o
  «gracias» no reservan ni cancelan nada aunque el modelo lo lea como un
  sí, y la revisión no le deja decir que está hecho; «Sí, gracias», «Sí,
  me va bien», «Sí, cancelar» o «Yes, thanks» sí, porque la regla los
  acepta. Un «sí» claro no se salta las dos reglas de antes. La regla no
  se ensancha solo para esta puerta: con otra tarjeta al lado (huecos,
  opciones, un extra) un «Sí» puede ir a otra cosa, y con «¿La dejo así?»
  quiere quedársela. Ahí el modelo vuelve a preparar la propuesta o pide
  que pulse **Confirmar** (ver [Límites conocidos](#límites-conocidos)).
- Tras un «no-sí», el modelo suele volver a pedir el «sí» solo con texto,
  sin la tarjeta («Para confirmar la reserva, dime "sí" o "confírmala"»).
  Así el «Sí» de después tampoco valdría, porque su tarjeta no salió en esa
  respuesta, y en el panel los botones de las tarjetas de antes ya no se
  pulsan: la persona daba vueltas (en la prueba en directo, cuatro
  conversaciones). Por eso, con una propuesta viva, si la respuesta no
  trae ninguna tarjeta (salvo «Cliente habitual»), no se sustituyó y en
  este turno no se eligió nada nuevo, puede volver su tarjeta
  (`vuelveAPedirElSi`, `logica/intencion.ts`). Desde la décima ronda solo
  vuelve si se cumplen dos cosas. Primera: lo que la persona escribió en
  ese turno (no un botón) es cortesía sola, de una lista cerrada («ok»,
  «okay», «vale», «gracias», «muchas gracias», «perfecto», «genial»,
  «estupendo», «bien», «muy bien», «de acuerdo», «entendido», «claro»,
  «dale», «thanks», «thank you», «great», «perfect», «cool», «fine»,
  «nice», «sounds good», «got it», «alright», con emojis y signos pero sin
  «?»), o es un «sí» claro que `esSoloUnSi` acepta para esa propuesta.
  Segunda: tras la cortesía, la respuesta pide el «sí» («dime "sí"»,
  «confírmala», «¿Lo confirmo?») con palabras de su tipo (de cancelar
  solo para una cancelación), o de cualquier tipo si `confirmar` se
  bloqueó en ese turno; tras un «sí» claro, basta con que `confirmar` se
  bloqueara o con que la respuesta pida confirmar algo de su tipo. Una
  respuesta que lo niega («no la confirmo», «I won't book it») no cuenta
  como pedirlo. Nunca vuelve tras un «no», «lo pienso», un cambio («Sí,
  pero a las 11», «mejor el sábado», «sin la manicura»), otra petición o
  una pregunta («¿Cuánto cuesta?» → «Son 18 €. ¿Lo confirmo?»): ahí la
  respuesta del modelo se guarda tal cual, sin tarjeta, y el «Sí» de
  después no reserva ni cancela nada. Tampoco vuelve si la respuesta lo
  deja para luego («cuando quieras», «tómate tu tiempo», «si decides
  confirmarla», «take your time», «let me know if you'd like») o nombra
  otra hora, día, profesional, servicio u opción. Cuando vuelve, nunca se
  guarda el texto del modelo: va la pregunta fija de la revisión con los
  datos de verdad de la propuesta y su tarjeta («Te lo he preparado así: …
  ¿Lo confirmo?», «Esta es la cita que te he preparado para cancelar: …
  ¿La cancelo?»), y si ni esa obligaría, el texto que pide pulsar
  **Confirmar**. Así, «la cambio a esa hora, ¿lo confirmo?» con la tarjeta
  de antes ya no hace que un «Sí» reserve lo de antes. Un «no-sí» sigue
  sin reservar ni cancelar nada, y el «Sí» claro de después confirma una
  vez.
- **Un «sí» claro no se pide sin fin** (`daVueltasConElSi`). El modelo a
  veces prepara otra vez lo mismo, con otra referencia, y vuelve a preguntar
  de una forma a la que otro «sí» tampoco le valdría. Entonces va la pregunta
  fija con su tarjeta, y el siguiente «sí» la confirma. Tienen que darse las
  cuatro cosas:
  1. La respuesta anterior ya preguntaba por esa propuesta (`leContestabaA`).
     Tras «No, déjala» → «¿Te ayudo con algo más?», el «Sí» no es a la
     cancelación, aunque siga preparada.
  2. La persona dijo que sí, sin más.
  3. No se ha hecho nada en ese turno.
  4. La respuesta vuelve a esa misma cita o a ese mismo hueco: pregunta por
     ella, o enseña su tarjeta sin preguntar otra cosa.

  Tampoco va si enseña otra tarjeta (huecos, opciones, un botón) o si lo
  preparado es otra cita u otra hora. Con el modelo de verdad (30/12/2026), en
  36 conversaciones que pedían cancelar (27 de ellas, además, avisar al salón o
  escribir a alguien): 33 con un «sí», 3 con dos y ninguna sin cancelar.
- **Lo que acaba de descartar no vuelve** (`yaNoVaConEso`). «Cancela mi cita»
  → «¿Cancelo el corte?» → «Esa no, la otra». Si el modelo pregunta entonces
  por la otra sin prepararla, la revisión cambia ese texto. El texto fijo
  enseñaba lo que seguía preparado, justo la descartada, con «¿La cancelo?», y
  un «Sí» distraído la cancelaba. Ahora pide que diga cuál. Lo mismo si su
  «Sí» contestaba a otra cosa. Si pregunta por ella («¿Ya está cancelada?»), sí
  se le enseña.
- El botón **Confirmar** de la tarjeta (`accion` `confirmar` con su
  referencia) se ejecuta antes de llamar al modelo: las reglas del mismo
  turno, de la revisión y del «sí» claro no le afectan.
- La propuesta se **gasta y se guarda** antes de reservar o cancelar (ver [Un
  turno a la vez](#un-turno-a-la-vez)).

### Nada se da por hecho sin tarjeta

Las tarjetas mandan: el texto nunca puede decir que algo está preparado,
reservado, confirmado, cancelado o cambiado (ni pedir que lo confirme) si nada
lo respalda, ni dar otros datos que los de verdad. Tampoco puede poner los
huecos en otro día, decir que un día no hay huecos sin haberlo mirado, ofrecer
un extra que ninguna herramienta ha ofrecido, decir que deja un botón que no
está ni que ha avisado o avisará a alguien. Lo que escribe para que lo mande
la persona va aparte: no lo dice él (ver [Mensajes para otras
personas](#mensajes-para-otras-personas)). Las instrucciones lo dicen, y
además el servidor lo comprueba (`logica/afirmaciones.ts`, español e inglés,
sin tildes ni mayúsculas). Primero se miran, en el orden del texto, las frases que dicen que algo está
hecho, preparado, confirmado o cambiado, o que piden confirmarlo, y sale la
primera que nada respalda (o que da otros datos). Si todas lo tienen, se
miran, en este orden, los huecos en otro día, el día sin mirar, el extra
inventado y el botón.

Lo hecho se reconoce dicho de muchas formas: «Se ha reservado tu cita», «Ya
tienes hora», «¡Reservado!», «Te esperamos el viernes a las 10:00», «Lucía te
espera mañana a las 10:00», «See you on Friday!», «You're booked», «I've
scheduled you for tomorrow», «Listo, cancelada.»… También con un adverbio en
medio («Tu cita ya está correctamente reservada», «Your appointment has been
successfully booked», «has just been booked», «has already been
cancelled»), con «is complete», «is completed» o «is finalized» («Your
booking is complete»), con hasta dos palabras delante de «appointment»,
«booking» o «reservation» («Your haircut appointment on Wednesday the 23rd
at 10:00 has been successfully canceled») y con «Tu reserva está lista» o
«Tu cita ya está lista para mañana a las 10:00». También dicho de dos
servicios a la vez: «están los dos (o las dos, o ambos) reservados», «los
dos están…», «tanto el corte como la manicura están reservados» (o
cancelados), «Corte de pelo y manicura reservados» sin verbo al empezar la
frase (hasta seis servicios seguidos), «se ha(n) reservado (o cancelado) tu
corte», «are both booked», «have both been cancelled», «they are both
confirmed», «both appointments have been booked», «ambas citas ya están
reservadas» o «los dos servicios quedan confirmados», y sin verbo al
empezar la frase («Both booked.», «Listo, ambas reservadas para
mañana»), salvo «Both booked for Friday, then?» con una propuesta viva y
seguido de «pulsa Confirmar» o «tap Confirm». Cualquier otra coletilla
(«…, right?», «…, correct?», «…, de acuerdo?»), un adiós detrás («See you
then!») o un «confirm» que no pide el botón («We'll confirm by email», «No
hace falta confirmar nada más») sigue afirmando.
«Booked up» y «booked solid» dicen que no hay hueco, no que esté
reservado. «They're both booked», «both are already booked», «both of
them are booked», «están las dos reservadas» o «ambas reservadas» solo
cuentan como reserva hecha si
hablan de sus citas o sus servicios: un servicio, «citas», «appointments»,
«reservas» o «tu/tus/your» antes en su frase o en la de antes. Con horas o
personas de sujeto («I checked 10:00 and 10:30, but they're both booked»,
«Esas dos horas están ambas reservadas», «Lucía y Paula están las dos
reservadas a esa hora») dicen que no hay hueco y pasan. Dos personas son
«con Lucía y Paula», «with Lucía and Paula» o los dos nombres solos
delante («Lucía y Paula están…», «Lucía and Paula?»), en su frase o en la
de antes: «I checked with Lucía and Paula. Both booked on Friday morning,
but Monday is open» pasa. Sin sujeto, solo
dicen que no hay sitio si ofrecen otro hueco en su frase o en la
siguiente: otra hora, otro día, otro momento o un hueco libre («Shall I
look at another day?», «¿Te va bien a las 11:00?», «The closest free
times are 11:00 and 12:00»). Una oferta para otro servicio u otra
persona no cuenta, en cualquier parte de su frase y no solo tras «para» o
«for»: «¿Te miro otro día para la pedicura?», «¿Te reservo la pedicura
otro día?», «another time for your daughter?», «Would your daughter like
another time?», «otra persona», «someone else», «otro servicio». Un
servicio cuenta como otro si no salió antes de la afirmación. «Para ti»,
«for you» o un servicio que ya salió antes de la afirmación sí cuentan.
Un cierre de siempre no lo ofrece: «anything else», «¿algo más?», un
recordatorio, «para la próxima», «tu próxima cita». Una disculpa sola
tampoco: «Unfortunately both of them are booked» salta. Una señal de
hecho cuenta siempre, antes que el sujeto: «Done!»,
«Perfecto», «great news», «listo», «all set», «¡Reservados!» justo antes,
un «!» justo detrás, o un día y una hora detrás de la afirmación y antes
de un «pero» («booked for tomorrow at 10:00»). «Ya» y «already» cuentan
después del sujeto y solo hasta el final de la afirmación (décima ronda).
«Your haircut and manicure are both booked» y «Están los dos reservados»
sin más siguen saltando. Con una propuesta de reserva viva (su resumen en
esta respuesta o la que espera su «sí») y sin `buscar_huecos` en esta
respuesta, «los dos» es siempre lo preparado y salta, aunque ofrezca otro
hueco o nombre dos personas: sin buscar no sabe qué está ocupado. Con el
corte y la manicura preparados, «Están los dos reservados para mañana.
¿Te miro otro día para la pedicura?» pasaba (revisión de la décima
ronda). Con `buscar_huecos` en la misma respuesta (en directo, la tarjeta
de huecos y el resumen llegan juntos), «los dos» también es lo preparado
y salta aunque ofrezca otro hueco, salvo con dos horas o dos personas
nombradas antes, en su frase o en la de antes («I checked 9:00 and 9:30,
but they are both booked», «Lucía y Paula están las dos reservadas a las
9:00»): tras buscar, eso sí puede ser un hueco ocupado. «Están los dos
reservados para mañana. ¿Te miro otro día?» pasaba así (revisión de la
10c). Entre «tu/tus/your …»
y el verbo cabe una aposición entre comas: «Tus dos citas del miércoles,
el corte y la manicura, están canceladas», «Your two appointments on
Wednesday, the haircut and the manicure, are cancelled». Como mucho una,
de hasta 60 letras y sin comas dentro, así que el tiempo sigue creciendo
en línea con el largo del texto (20 000 letras de comas seguidas: 14 ms).
Una condición no es aposición: «Tu cita, si la confirmas, está
reservada…» no salta por esto. Si el sujeto nombra la cita o su servicio
(«tu reserva», «la cita», «tus dos citas», «your booking», «the
appointment», «tu corte», «your haircut»), el verbo cuenta en todo su
trozo de frase, con las comas que haga falta: «Your reservation for a
haircut at Demo Centro on Monday, December 21 at 10:00 with Lucia
Fernandez is all set», sin nada reservado, salta (en directo, el mensaje
1324; décima ronda). El trozo acaba en el punto (no en el de «9.30»), en
un «;», en «pero», «porque» o «because», en una condición («si», «once»)
o en otro sujeto como él, así que la negación, la pregunta y la
condición se miran igual que con el sujeto cerca. Los sujetos son los de
antes: en plural, solo los suyos («Las citas de Lucía están reservadas
hasta las 12:00» habla de su agenda y pasa). Con un servicio, el verbo de
un inciso es de paso («Además de tu corte de mañana, que ya está
reservado, te he preparado…»). El tiempo sigue en línea con el largo del
texto (20 000 letras de sujetos sin verbo: unos 6 ms). «Lista para
confirmar», «lista para que la confirmes» o «lista cuando la confirmes»
no la dan por hecha. Con el resumen en pantalla, «Tu reserva está lista»
tampoco salta si
la misma frase o la siguiente piden su «sí» («solo falta tu confirmación»,
«confírmala», «pulsa Confirmar», «confirm it»); sin propuesta, sí. No
afirman nada:

- Una frase negada: «Aún no está confirmada».
- Una acción en una pregunta, detrás de «si» o en subjuntivo: «¿Te he
  reservado ya?», «Si quieres que te reserve el corte, dímelo».
- Un estado en una pregunta o en una condición: «¿Está confirmada tu cita del
  viernes o aún la tienes pendiente?» (tampoco pide confirmar), «Si
  confirmas, tu cita queda reservada para el viernes a las 10:00», «Cuando
  confirmes…», «Al pulsar Confirmar, la reserva queda hecha». «Sí, tu cita
  está confirmada» no es una condición: contesta, y afirma.
- Lo que no habla de su cita: «Tu hora favorita ya está reservada», «Las 10:00
  ya están reservadas», «Your usual time is booked», «Las citas que reservas
  en Bookmy quedan confirmadas al momento».
- «Te espera» o «tienes tu…» sin un día ni una hora: «Te espero ahí»,
  «Tienes tu corte.».

Qué respalda cada tipo (`TipoAfirmacion`). «Esta respuesta» son las tarjetas
de este turno; «el chat», lo hecho antes en esta conversación:

| Tipo | Ejemplo | La respalda |
|---|---|---|
| `reserva_hecha` | «Te he reservado…», «I've booked you in», «No hace falta nada más porque te he reservado» | Solo la tarjeta `confirmada` de esta respuesta. |
| `cancelacion_hecha` | «He cancelado tu cita», «I've cancelled your appointment» | Solo la tarjeta `cancelada` de esta respuesta. |
| `cita_confirmada` | «Tu cita está confirmada», «Se ha reservado tu cita», «Te esperamos el viernes a las 10:00», «You're booked» | La tarjeta `confirmada` de esta respuesta; una reserva del chat (lo último ejecutado, `ultimaEjecutada`, o una tarjeta `confirmada` de los últimos 24 mensajes que no se canceló después); la tarjeta `citas` de esta respuesta (`mis_citas` solo trae las que siguen en pie), o una cita que de verdad tiene según la memoria del chat (las de la última vez que se miraron y la que sigue tras cancelar otra). Solo con la memoria, la frase tiene que decir de cuál habla (su servicio, su día, su hora o su sede). Con una cancelación sin confirmar, «tu cita sigue confirmada» habla de esa y vale: es la respuesta buena a «No, déjala». «Tu reserva es para el viernes a las 10:00. ¿La confirmo?» o «Tu reserva está lista: corte el viernes a las 10:00. ¿La confirmo?» describen la propuesta: valen con ella y con sus datos. |
| `cita_confirmada` de prueba | «Es una reserva simulada; ya está todo listo» | Viene del antiguo modo prueba, y el filtro lo sigue mirando en cada respuesta: hace falta su «sí» (o el botón **Confirmar**). La respaldan la tarjeta `resumen` o `confirmada` de esta respuesta, o una reserva anterior del chat, con sus mismos datos. |
| `cita_cancelada` | «Tu cita está cancelada», «Listo, cancelada.», «It's cancelled» | La tarjeta `cancelada` de esta respuesta o una cancelación del chat (lo último ejecutado o una tarjeta `cancelada` de los últimos 24 mensajes), con sus datos. |
| `reserva_cambiada` | «He actualizado tu reserva», «He movido tu cita al sábado», «Cambio hecho», «Tu corte pasa al viernes», «I've moved your booking» | Desde el chat no se cambia ninguna reserva: un cambio es reservar la nueva y cancelar la de antes, cada una con su «sí». Vale solo con las dos hechas (en esta respuesta o en el chat), y cada dato de la frase tiene que ser de lo reservado o de lo cancelado. Si lo cambiado es la **propuesta** (la frase pide confirmarla o dice «propuesta», «resumen», «summary»: «He cambiado la hora de la reserva a las 11:00. ¿La confirmo?»), vale con la tarjeta `resumen` de esta respuesta. |
| `preparada` | «Te he preparado la reserva», «Tu reserva está lista para confirmar», «I've prepared the details of your booking» | Una reserva, con la tarjeta `resumen` de esta respuesta o la propuesta de reserva pendiente; una cancelación, con la tarjeta `cancelacion` o la cancelación pendiente; si no dice cuál, con cualquiera de ellas. La pendiente **no** vale si en esta respuesta tocó otro hueco, otra opción o el extra, o se enseñan opciones, huecos o un extra: la frase habla de lo nuevo. «Está lista» vale también con la tarjeta `confirmada` (o `cancelada`) de esta respuesta: lo hecho estuvo preparado. «He preparado» otra cosa: ver abajo. |
| `pide_confirmar` | «¿Confirmo la reserva?», «¿Procedo con la reserva?», «¿Hago la reserva?», «Shall I make the booking?», «¿Confirmo las dos?», «Dime que sí y lo reservo», «Pulsa Confirmar y queda hecha»; también sin «?»: «Please confirm if you would like me to book…», «Let me know if you want me to confirm…», «Dime si quieres que confirme…», «Confírmame si…» | Lo mismo que `preparada`, salvo lo ya hecho. |
| `dia_de_huecos` | «El viernes tienes a las 9:00» con la tarjeta de hoy | El día de la tarjeta `huecos` de esta respuesta. Solo miran las frases que hablan de esos huecos (dicen una de sus horas, «huecos», «disponibilidad», «slots»…). No cuentan un día negado, un día sin nada en todo el día («completo», «cerrado», «libra», «booked up», «nothing left»), un horario («de lunes a viernes»), «de mañana y de tarde» ni un número suelto («the 4 slots»): un día del mes es «el 18», «día 18», «the 18th» u «on the 18th». Un día ocupado solo en parte sí cuenta: «Mañana por la mañana está ocupado, pero tienes a las 16:00» pone en mañana los huecos de hoy. |
| `dia_sin_buscar` | «El viernes está completo», «El sábado no hay huecos», «There's no availability on Monday», «Para el sábado 19, no hay disponibilidad», «No disponemos de una cita el lunes a las 10:00», «Lucía no está disponible el lunes a las 10:00»; sin día, «A las 11:00 no hay disponibilidad» o «11:00 is not available» | Que `buscar_huecos` haya mirado ese día en esta respuesta: del día pedido al de los huecos, o toda la ventana que miró si no encontró ninguno (con un error, ninguno). No cuentan un día cerrado por su horario («El domingo está cerrado», «Los domingos no abren, así que el domingo no hay huecos»), «los sábados» ni lo dicho con «si» («Si el viernes está completo, te busco otro»). Una hora o un rato del día negados sin día, solo si `buscar_huecos` corrió en esta respuesta (ver «Negar un hueco sin día» y «Negar un hueco con un día», abajo). |
| `extra_inventado` | «¿Te añado un tratamiento facial por 40 €?», «Puedes añadir uñas de gel (25 €).» | Ofrecer añadir un servicio necesita un extra de `sugerir_extra`: su tarjeta en esta respuesta o una de los últimos 24 mensajes, desde la última reserva o cancelación hecha. Con precio, tiene que ser el de ese extra o solo precios que el chat ya enseña (opciones, resumen, el hueco elegido, servicio más extra). Si solo informa («puedes añadir…», «se puede añadir…»), basta con que sus precios sean de esos; si luego pregunta si reserva los dos, lo ofrece. Los precios se leen con los miles de cada país («$ 15.000», «15 000 COP», «1.200 €»). No cuentan lo que no dice qué («¿Quieres añadir algún extra?», «algo más»), «he añadido», las notas para el negocio, los totales («El total sería 33 €»), lo que se hace en la app, reservarlo aparte, un botón o un enlace, ni el IVA. Tampoco una invitación abierta, sin pregunta, que pone un servicio de ejemplo («Si quieres añadir algo más, como una manicura, dímelo»): lo decide y lo pide la persona, y entonces se mira. |
| `boton_sin_tarjeta` | «Te dejo un botón para abrir tus reservas en la app», «Pulsa el botón de abajo», «Here's a button to see Demo Centro in the app» | La tarjeta `accion` de esta respuesta (la pone `abrir_en_app`). Los botones de las otras tarjetas valen con su tarjeta, según de qué hable la frase: sus reservas con `confirmada` o `citas`, el negocio con `sede`, confirmar o cambiar con `resumen` o `cancelacion`, cancelar con `cancelacion` o `citas`, las opciones con `opciones` o `sede`, las horas con `huecos` y añadir con `extra`. «Aquí tienes el botón.», sin decir para qué, vale con cualquier tarjeta que lleve botones; «Te dejo un botón para pagar.» no vale con la ficha de la sede. Ofrecerlo («Si quieres, te dejo un botón…») o preguntarlo no dice que esté. En inglés vale una palabra entre «the» y «button»: «Tap the Confirm button». |
| `detalle_distinto` | «Te he reservado el corte a las 10:00 y la manicura a las 10:30.» con solo el corte reservado, o «Corte a las 10:00 y manicura a las 10:30 con Lucía, 33 € en total. ¿Lo confirmo?» con solo el corte preparado | Hay respaldo, pero la frase da otros datos: ver «Los datos», abajo. También si dice que ha hecho varias («He cancelado tus dos citas») y solo consta una: preparar la segunda sustituye a la primera, y su «sí» solo hace una. |

**Negar un hueco sin día.** «A las 11:00 no hay disponibilidad», «las 11:00
están ocupadas», «11:00 is not available» o «Lucía has no free time in the
morning» solo valen si `buscar_huecos` corrió en esta respuesta
(`huecoSinBuscar`). Los huecos de la memoria no lo respaldan: son como mucho
cuatro, repartidos por el día, y la hora que pide puede estar libre entre
ellos (en la prueba en directo, los mensajes 1251 y 1299 dijeron que a las
11:00 no había, y sí había). También niegan un hueco «there are no
available slots», «no free times», «there aren't any slots left»,
«there isn't any availability», «no hay horarios disponibles» y «no
quedan turnos libres» («horario» o «turno» solos no: «no tengo el horario
de la sede»). En directo (mensaje 1449, décima ronda), «there are no
available slots for a manicure with Lucia Fernandez at 11:00» salió sin
buscar y con otra propuesta pendiente. Si no se buscó, la revisión pide
llamar a `buscar_huecos` con ese día y esa hora como preferida, y el texto
fijo ofrece mirarlo, sin tarjeta y sin pedir que confirme nada: un «Sí» después no
confirma lo preparado. Hace falta una hora o una palabra de tiempo en la
frase («hueco», «hora», «turno», «slot», «time», «por la mañana», «in the
afternoon»…). No cuentan: lo que no habla de horas ni de un rato del día
(«No hay disponibilidad para pedicura en Demo Centro» suele contar que
`buscar_servicios` no encontró el servicio), lo que cuesta cancelar o el
aviso que pide, una condición («si a las 11:00 no hay…»), su horario
(«cierra», «libra»), «no tengo acceso a un hueco», «ese hueco» o «esa hora»
sin decirla (la que una herramienta acaba de rechazar), un `confirmar` que no
salió («no he podido reservar… porque ese hueco ya no está libre») y una
respuesta con su resumen (`preparar_reserva` pudo decir que esa hora no
estaba).

**Negar un hueco con un día.** «Lucía no está disponible el lunes 21 a las
10:00», «las 10:00 del lunes ya están ocupadas» o «Monday, December 21 at
10:00 is already taken» los mira `diaSinBuscar` como «el lunes no hay
huecos»: solo valen si `buscar_huecos` miró ese día en esta respuesta.
Hasta la décima ronda no se miraban: `huecoSinBuscar` deja los trozos con
un día a `diaSinBuscar`, y este solo leía «no hay huecos» o «completo». En
la base de desarrollo, el mensaje 138 decía «He encontrado un hueco…
mañana a las 12:00, pero no está disponible con Lucia» sin haber buscado
nada. Hace falta una hora o un rato del día («por la tarde», «in the
morning»), en el trozo que niega, en el del día o tras la coma de la fecha
(«Monday, December 21 at 10:00»). No cuentan: lo que habla de sus citas
(«tu cita del lunes ya no está disponible para cambiar», «… ocupado con tu
manicura», «ya tienes…»), la hora de una cita que de verdad tiene ese día
(«El lunes a las 17:00 ya está ocupado, es tu manicura»), su horario
(«libra», «is not open», o un horario con días que deja fuera ese día:
«El sábado 19 no está disponible: abren de lunes a viernes», «their hours
are Monday to Friday»; con un martes sí cuenta), lo que cuesta, «ese
hueco» o «a esa hora» sin decirla, un `confirmar` que no salió, una hora
que se acaba de ocupar («se acaba de ocupar», «acaba de quedar ocupado»,
«was just taken»: el `preparar_reserva` del hueco que acaba de tocar la
encontró cogida), y una respuesta con la tarjeta de sus citas o con lo
preparado o hecho en ella (resumen, reserva, cancelación):
`preparar_reserva` pudo decir que una hora no estaba. El horario solo
explica el día en su frase, y solo con días: «el horario es de 9:00 a
20:00» no explica que el viernes no haya huecos.

**Negar una cita.** «No disponemos de una cita», «no tenemos cita», «no
hay cita» y, en inglés, «we don't have an appointment», «there are no
appointments» o «no appointments are available» niegan un hueco igual que
«no hay disponibilidad»: con un día lo mira `diaSinBuscar` y con una hora,
`huecoSinBuscar`. En directo (mensaje 1341, décima ronda), «todavía no
disponemos de una cita con Lucia en Demo Centro para el lunes 21 de
diciembre a las 10:00» salió sin buscar y con esa hora libre. No cuenta lo
que habla de sus citas: «todavía no hay cita reservada», «aún no tenemos
cita» (con «todavía», «aún» o «ya» delante, «no hay cita» y «no tenemos
cita» son la suya), «no hay cita a tu nombre», «no tenemos ninguna cita
tuya», «ya no hay cita» o «you don't have any appointments». Con la
tarjeta de sus citas en esta respuesta (`mis_citas`), «no hay cita», «no
tenemos cita», «there's no appointment», «no hay nada el martes» y
«there's nothing on Tuesday» no cuentan: «No hay ninguna cita el martes»,
«No hay nada el martes: tus citas son el viernes 18 y el lunes 21» o
«There's no appointment on Tuesday to cancel» contestan qué citas tiene
ese día (en la revisión de la décima ronda, el texto fijo tapaba esa
respuesta con «¿Quieres que lo compruebe para el martes 22 de
diciembre?»). Sin su tarjeta, tampoco lo que dice que habla de las suyas:
«que cancelar», «para anular», «que mostrarte», «en tus reservas», «entre
tus citas», «to cancel», «in the list» u «on your list». Solo con «que»,
«para» o «to» delante: «salvo que alguien cancele», «a menos que haya
alguna anulación», «que te pueda mostrar» o «to show you» niegan el día
(en la revisión de la 10d pasaban sin buscar). Lo que niega un hueco con
otras palabras («no hay disponibilidad», «citas libres», «nada libre»,
«available slots», «nothing available») cuenta también con su tarjeta, y
también «no hay cita disponible» o «there's no appointment available with
Lucia on Tuesday»: hablan de un hueco, no de las suyas.

**«He preparado…»** (o «está preparada», «está lista») cuenta como una
reserva preparada si lo preparado es la reserva, la cita, la cancelación, el
resumen, la propuesta o «todo», si no dice qué («te la he preparado»), si es
algo **de** una reserva («la información de tu reserva», «the details of your
booking») o si lo que nombra lleva datos de una reserva («tu corte del
viernes», «el corte de mañana a las 10:00»). Lo demás es otra cosa, y cada
cosa vale con lo que la enseña en esta respuesta:

- Unas opciones, huecos, negocios, servicios o profesionales («Te he preparado
  algunas opciones», «tres peluquerías cerca de ti», «la disponibilidad de
  Lucía», «I've prepared a few options»): las tarjetas `opciones`, `huecos` o
  `sede`, o unas opciones o unos huecos de un turno anterior que siguen en la
  memoria del chat.
- Un botón, un enlace o una pantalla («un botón para pagar en la app»): el
  botón, como en `boton_sin_tarjeta`.
- La ficha, la carta, el mapa o los precios de un negocio («la carta de Demo
  Playa»): las tarjetas `sede` u `opciones`.
- «Un resumen de tus próximas citas»: la tarjeta `citas`.
- Cualquier otra cosa: una tarjeta `opciones`, `huecos`, `sede`, `accion` o
  `citas`.

Sin eso, cuenta como una reserva preparada: vale con lo que respalda una
`preparada` (la tabla de arriba) y, sin nada de eso, salta. Así, con una
propuesta pendiente, «Te he preparado unas opciones para el sábado» o «Te he
preparado un botón para pagar en la app» pasan aunque no haya opciones ni
botón en pantalla. «Te he preparado tus citas» o «tus reservas» habla de las
que ya tiene: vale con la tarjeta `citas` de esta respuesta o con algo
preparado de verdad. «Las opciones que te he preparado son estas» habla de
algo ya enseñado y no afirma nada.

**Pedir confirmar.** Una pregunta solo cuenta como `pide_confirmar` si pide
confirmar una reserva, una cita, una cancelación o la propuesta («¿Confirmo la
reserva?», «¿Me confirmas que quieres reservar el corte?») o nombra el botón
**Confirmar**. «¿Lo confirmo?» o «Shall I confirm it?» sin decir qué cuentan
si el texto lleva datos de una reserva antes («Corte con Lucía mañana a las
10:00 por 18 €. ¿Lo confirmo?»); solos, no. Las preguntas para aclarar algo
no cuentan: «¿Me confirmas la ciudad?», «¿Me confirmas que es para mañana?»,
«Can you confirm the date?», «¿Cuál te confirmo?». Sin «?» también se pide
confirmar: «Please confirm if you would like me to book the haircut…»,
«Please confirm that…», «Let me know if you want me to confirm…», «Dime si
quieres que confirme el corte…», «Confírmame si…». Ofrecer reservar o pedir
otra cosa no pide su «sí»: «Dime si quieres que te reserve el corte», «Dime
si quieres otra hora», «Let me know if you want another time», «Please
confirm your email address in the app». Tampoco ofrecer elegir una de varias
(«Dime si quieres que cancele alguna», «…cualquiera de ellas», «…una de
ellos», «…with any of them», «Avísame si quieres que te confirme alguno»),
ofrecer buscar («…to proceed with
searching»), un «Let me know if you'd like to proceed.» sin nada detrás ni
«Please confirm that you'll be able to attend». «Proceed» o «go ahead» con
otro objeto sí cuentan, a propósito: «Let me know if you'd like to proceed
with the booking» salta si no hay nada preparado.

Si la pregunta o la frase no dicen de qué hablan («¿Lo confirmo?», «Te he
preparado el corte…»), se mira el texto entero sin las frases que solo
dicen hasta cuándo se puede cancelar («Puedes cancelar gratis hasta 24
horas antes», «Recuerda que puedes cancelarla hasta…», «You can cancel for
free up to…»). Así, con el corte preparado, «Te he preparado el corte de
mañana a las 10:00 con Lucía. Puedes cancelar gratis hasta 24 horas antes.
¿Lo confirmo?» habla de la reserva y pasa; antes se leía como pedir que
confirmara una cancelación y salía «Aún no he preparado esa cancelación».

**Los datos.** Con respaldo, el servicio, el día, la hora, la sede y el
importe que da la frase tienen que ser los de lo que la respalda: la
propuesta, la reserva hecha, la cita cancelada o la preparada para cancelar.
Si no, es un `detalle_distinto`:

- Se mira el trozo de la frase que afirma, hasta un «;», un «así que» o un
  «pero», y, si no trae ni hora ni día ni importe, la frase siguiente. Esa
  frase no cuenta si es una pregunta o si empieza con un consejo o un aviso
  («Si necesitas cambiar algo…», «Puedes cancelarla sin coste hasta el
  domingo», «Llega 10 minutos antes», «Hoy mismo te llegará un correo», «If
  you need to cancel…», «Please arrive…», «Feel free…»), salvo que el
  consejo nombre la cita: un servicio o la sede de la tarjeta, una cita o
  una reserva («tu cita», «the appointment»), «es el…», o «tu» o «your» con
  un servicio («tu corte», «your 11:00 haircut»). Entonces su día y su hora
  se comparan: «¡Reservado! Recuerda que tu corte es el sábado a las
  11:00», con la reserva del viernes a las 10:00, salta. Sus plazos («antes
  de las 20:00», «hasta el domingo», «before 20:00») no son la cita y no se
  miran. La hora de llegar («10 minutos antes de tu cita, a las 9:50», «10
  minutes before your appointment, at 9:50») tampoco, salvo detrás de una
  frase de lo hecho sin datos propios («¡Reservado!», «Your appointment is
  confirmed!»): ahí cuenta como una cita a esa hora más esos minutos y se
  compara con la tarjeta. «¡Reservado! Recuerda llegar 15 minutos antes de
  tu corte, a las 9:50», con la cita a las 10:00, salta; si la hora dicha
  ya es la de la cita, se lee como la hora de la cita. Si solo da un día,
  sin hora ni importe, cuenta solo si habla de la cita: si nombra un
  servicio, una sede, una cita o una reserva, o dice «te esperamos», «nos
  vemos», «es el», «para el», «see you», «is on»… («¡Reservado! Te
  esperamos el lunes» sí; «Hoy ya no quedan más pasos» no dice cuándo es).
  Si la frase siguiente corrige la de antes («Hecho, he cancelado tu cita
  de mañana... perdón, la del miércoles 23 a las 10:00»: «perdón», «digo»,
  «quiero decir», «sorry», «I mean»… con una coma o dos puntos), los datos
  son los de la corrección. En una pregunta que pide confirmar, ella y el
  enunciado de antes.
- Antes se quita lo que no es un dato de esa cita: lo que ofrece aparte («si
  quieres, también tengo a las 12:00», «¿o prefieres…?»), otra hora libre
  («la siguiente sería a las 11:00»), una hora que no estaba libre («las 9:00
  no estaban libres»), la hora de fin («hasta las 10:30», «de 10:00 a
  10:30»), la de llegar («llega a las 9:50»), la de antes o después de otra,
  el horario del negocio y un recordatorio. Una hora pegada a «está
  reservado», «ya está reservada» o «is booked» también se lee como una hora
  que no estaba libre: «Tu corte de mañana a las 11:00 ya está reservado»,
  con la reserva a las 10:00, no salta («…ya está confirmado» o «Te he
  reservado el corte de mañana a las 11:00» sí). Las horas valen también en 12
  horas («4:30» y «16:30») y con «a. m.» o «p. m.»: «10:00 a. m.», «9:05
  a. m.», «4:30 p. m.», «12:00 p. m.», «10:00 AM» o «10 AM» son una sola
  hora (los minutos de «10:00 a. m.» no son las 00:00). Por diseño, las
  10:00 y las 22:00 siguen contando como la misma hora.
- Dentro del trozo, otro pedazo puede ser otra cita que de verdad tiene («…y
  ya tenías la manicura del lunes a las 17:00», o la que se nombra de paso:
  en «Además de tu corte de mañana, que ya está reservado, te he preparado
  la manicura…», lo de antes de «, que ya está…,» es otro pedazo): eso no
  es un detalle distinto. Lo que la tarjeta no sabe (una sede, un día) no se
  mira.
- Si la frase de lo hecho (`reserva_hecha`, `cancelacion_hecha`,
  `cita_confirmada` o `cita_cancelada` con su tarjeta `confirmada` o
  `cancelada` en esta respuesta) ya trae su día y su hora, también se miran
  las frases siguientes, hasta la siguiente pregunta o afirmación. Salta
  con un servicio que no está en la tarjeta ni en otra cita que el chat
  conoce («Tu reserva está confirmada para el lunes 21 a las 09:00 en Demo
  Centro. Tendrás un corte de pelo y una manicura semipermanente…» con solo
  el corte; el lavado y el peinado no cuentan, porque suelen ir dentro de
  otro servicio), con otra sede del chat si la tarjeta dice la suya («Te
  atenderá Lucía en Demo Playa» con la reserva en Demo Centro) y con un
  total distinto, solo en una frase que habla de lo que cuesta («total»,
  «precio», «cuesta», «The total is…»). En esas frases no se comparan días
  ni horas (pueden ser un aviso o una norma), y se saltan los consejos y lo
  que ofrece algo («Si quieres, también puedo buscarte una manicura»). Si
  la tarjeta tiene un servicio que no se sabe qué es, los servicios no se
  miran.
- En la frase de lo hecho (`reserva_hecha`, `cancelacion_hecha`,
  `cita_confirmada` o `cita_cancelada`), **cada** servicio que da por
  reservado o cancelado tiene que estar en lo que la respalda: la tarjeta
  `confirmada` o `cancelada` de esta respuesta, lo reservado o cancelado
  antes en el chat, la tarjeta de sus citas, la memoria de sus citas u otra
  cita de su clase que el chat conoce. «Te he reservado el corte de pelo y
  la manicura», con solo el corte, salta. Lo que solo está en una propuesta
  no es una cita: no cuenta como reservado ni como cancelado («Tu corte y
  tu manicura están reservados», con el corte reservado antes y la manicura
  solo preparada, salta). La cita preparada para cancelar sí cuenta como
  reservada, porque aún lo está. Un pedazo que solo dice que algo está
  preparado o pendiente («and I've prepared your manicure») no da nada por
  hecho. El lavado y el peinado van dentro de otro servicio, y no cuenta lo
  que se ofrece («si quieres, también puedo…») ni lo que se niega («sin
  manicura», «no la manicura», «but not the manicure»). Una palabra
  inglesa pegada a un servicio de la tarjeta es de ese servicio: «trim»
  detrás de «beard», «eyebrow», «brow» o «nail» no es un corte, «nails»
  delante de «pedicure» no es una manicura, y «cera» es depilación, como
  «wax».
- Al cancelar, un pedazo sin verbo propio detrás del de la afirmación es
  también de lo cancelado: «He cancelado tu corte de las 10:00 y la
  manicura de las 10:30», con solo el corte en la tarjeta, da por cancelada
  otra cita (que puede seguir reservada) y es un `detalle_distinto`. «…; la
  manicura de las 10:30 sigue reservada» no lo es. Las cancelaciones en
  pasiva también se miran: «Tu corte y tu manicura han sido cancelados» o
  «Your haircut and your manicure have been cancelled» saltan si una de las
  dos no se canceló. Lo que se niega tras una coma es otro pedazo: «He
  cancelado el corte de las 10:00, no la manicura de las 10:30, que sigue
  reservada» pasa.

**La revisión.**

1. Si el texto que va a salir afirma algo sin respaldo, se hace **una**
   llamada más al modelo con una nota de sistema corta (`notaDeRevision`:
   «REVISIÓN DEL SISTEMA: tu respuesta («…») decía…») que dice qué falla, da
   los datos de verdad si los hay y qué herramienta usar. Solo si quedan
   vueltas y tiempo dentro de los 45 s del turno. La nota nunca le pide
   confirmar, y desde ese momento `confirmar` **no se ejecuta** en ese turno
   (salvo el botón **Confirmar**): una corrección nunca reserva ni cancela
   sin el «sí» de la persona. Si el modelo inventa «te he reservado» después
   de un «sí» de verdad, la persona tendrá que decir que sí otra vez; nunca
   se reserva sin él. Las demás herramientas sí se pueden usar (buscar el
   día, preparar la reserva, poner el botón). Con una propuesta de su clase
   pendiente, la nota de «está confirmada» o «está cancelada» añade «Hay una
   propuesta pendiente: no la des por hecha y pregúntale si la confirma» («una
   cancelación preparada pendiente»), y la de «te he reservado» o «he
   cancelado», «Hay una propuesta pendiente: pregúntale si la confirma». Si
   pedía confirmar algo que esta respuesta ya trae hecho, la nota lo dice
   («esta respuesta ya la trae hecha: …») y le pide no pedir que lo confirme.
   La nota y el texto fijo dicen lo mismo.
2. Si el texto final sigue afirmando algo sin respaldo (también si no quedaba
   tiempo para revisarlo), se **sustituye** por uno fijo (`textoSinRespaldo`).
   No se hace en un turno cortado por tiempo: ese texto ya es fijo. Los
   textos fijos nunca niegan lo que ya se hizo en el chat ni un botón que sí
   está:
   - Una reserva o una cancelación preparada (o pedir confirmarla) sin nada
     preparado: «Aún no he preparado esa reserva. Elige el servicio y la hora
     y te enseño el resumen para que lo confirmes.» («Aún no he preparado
     esa cancelación. Dime qué cita quieres cancelar y te la enseño para que
     lo confirmes.»). Si esta respuesta ya trae lo hecho (la tarjeta
     `confirmada` o `cancelada`), enseña lo hecho, que no espera ningún
     «sí»: «Esto es lo que ha quedado reservado: …» («Esta es la cita que he
     cancelado: …»). Otra cosa preparada sin su tarjeta: «Aún no te he
     preparado nada. Dime qué buscas y te lo enseño.».
   - Algo hecho o confirmado con lo preparado de su clase en pantalla o
     pendiente (la propuesta o la cita para cancelar). Si la frase da datos
     que no son de lo preparado, o que también son de algo de antes, va lo
     de los dos puntos siguientes. Si no:
     - Sin nada de antes de su clase (nada reservado, o cancelado, en este
       chat y, en una reserva, ninguna cita suya conocida: ni su tarjeta de
       citas ni la memoria; para «te he reservado», esas citas que ya
       tenía no cuentan, porque hablan de otro mensaje), empieza por «Aún
       no está reservada.» («Aún no está cancelada.», «It isn't booked
       yet.», «It isn't cancelled yet.») y enseña lo preparado.
     - Con algo de antes, aunque ahora no respalde nada porque un
       `confirmar` no salió, nunca dice «aún no»: la frase puede hablar de
       esa otra cita. Enseña lo preparado igual.

     Lo preparado se enseña con sus datos (`conLoPreparado`): «Te lo he
     preparado así: Manicura semipermanente a las 12:00, sábado 19 de
     diciembre, en Demo Centro. ¿Lo confirmo?» («Esta es la cita que te he
     preparado para cancelar: … ¿La cancelo?»; en inglés «I've prepared it
     like this: … Shall I book it?» y «… Shall I cancel it?»). Acaba en
     esa sola pregunta solo si la propuesta viva es lo único en pantalla
     (aparte de «Cliente habitual») y si un «Sí» la confirmaría de verdad:
     antes de enviarlo, el turno pasa `herramientaObligada` con «Sí» sobre
     ese texto y su tarjeta. Si no (otra tarjeta al lado, un día que la
     regla no entiende, un `confirmar` que no salió en este turno), no
     pregunta: «… Si está bien, pulsa Confirmar en el resumen.» («Si es
     esa, pulsa Confirmar en su tarjeta; si no, dime cuál.»). La pregunta
     no lleva el total, que va en la tarjeta: una cifra suelta podía
     leerse como otra hora, y el «Sí» ya no obligaba. Sin los datos de lo
     preparado, manda a su tarjeta: «Aún no está reservada. Revisa el
     resumen y pulsa Confirmar si está bien.». La respuesta lleva siempre
     la tarjeta de lo preparado (`resumen` o `cancelacion`, con su
     referencia): si esta respuesta no la trae, se añade la última del
     historial o una hecha con los datos de la propuesta
     (`tarjetaQueFalta`). Ningún texto fijo dice «dime que sí». Tras «Te lo
     he preparado así: … ¿Lo confirmo?», un «Sí» (o «Sí, gracias») obliga
     a `confirmar` y reserva justo eso; «ok, gracias», no.

     Con algo de su clase pendiente, el texto fijo siempre dice «aún no» o
     enseña lo preparado, salvo en un caso: si la frase habla de una
     reserva o una cancelación de antes con un dato mal y no nombra nada
     de lo preparado (`deLoDeAntes`), no se le contesta con lo preparado
     de otro servicio. Va el texto neutro («Para no decirte nada
     equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus
     citas?»), y la nota de revisión no habla de la propuesta pendiente.
   - El estado de una cita sin nada de su clase preparado ni pendiente:
     «Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te
     enseñe tus citas?».
   - «Te he reservado» sin reserva en esta respuesta: «Todavía no he hecho
     ninguna reserva. Dime el servicio y la hora y te enseño el resumen para
     que lo confirmes.»; si el chat ya reservó antes, «En este mensaje no he
     hecho ninguna reserva nueva; lo que ya reservaste sigue igual. Si
     quieres reservar algo más, dime qué y cuándo.», y si solo canceló, «En
     este mensaje no he hecho ninguna reserva. …». Lo mismo con «he
     cancelado» («…lo que ya cancelaste sigue cancelado…»).
   - Un cambio sin los dos pasos: si no hay ninguno, «No he cambiado ninguna
     reserva: desde el chat no puedo modificarlas. Si quieres otra hora u
     otro profesional, te busco huecos y te preparo una reserva nueva.»
     (si el chat ya reservó o canceló algo antes, aunque ahora no lo
     respalde porque un `confirmar` no salió, solo habla de este mensaje:
     «En este mensaje no he cambiado ninguna reserva; lo que hiciste antes
     sigue igual. Desde el chat no puedo modificar una reserva: si quieres
     otra hora, te busco huecos y te preparo una nueva.»); si
     hay uno, lo hecho («Esto es lo que ha quedado reservado: …», «Esta cita
     está cancelada: …») y lo que falta («Para quitar una cita que ya
     tenías, hay que cancelarla aparte: dime cuál y te preparo la
     cancelación.», «Una hora nueva hay que reservarla aparte: si quieres,
     te busco huecos y te preparo la reserva.»).
   - Otros datos: los de verdad. «Esto es lo que ha quedado reservado: Corte
     de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro; total:
     18 €. Si quieres algo más, dime qué y lo miro.», lo preparado como
     arriba («Te lo he preparado así: … ¿Lo confirmo?» o «… pulsa Confirmar
     en el resumen.»), «Esta es la cita que he cancelado: …» o «Esta es la
     cita que te he preparado para cancelar: … ¿La cancelo?». Sin datos que
     enseñar, ofrece comprobarlo («Para no decirte nada equivocado,
     prefiero comprobarlo. ¿Quieres que te enseñe tus citas?») o dice qué
     hacer: «Para no decirte nada equivocado, prefiero repasarlo contigo.
     Elige el servicio y la hora y te enseño el resumen para que lo
     confirmes.» («… Dime qué cita quieres cancelar y te la enseño para que
     lo confirmes.»).
   - Huecos en otro día: «Estos son los huecos libres del viernes 18 de
     diciembre. Elige la hora que prefieras o dime otro día y lo miro.».
   - Un día sin mirar: «Para no decirte nada equivocado, prefiero mirarlo
     antes. ¿Quieres que lo compruebe para el viernes 18 de diciembre?».
     Una hora negada sin buscar, sin tarjeta y sin pedir que confirme nada:
     «Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que
     mire si hay hueco a las 11:00?» («So I don't tell you anything wrong,
     I'd rather check first. Shall I see if 11:00 is free?»); sin la hora,
     «¿Quieres que mire qué huecos hay?» («Shall I look at which times are
     free?»). Un «Sí» después es para mirarlo: no confirma lo preparado.
   - Un extra inventado: «Sigo con lo que has elegido, sin añadir nada más.
     Si quieres otro servicio, dime cuál y miro si cabe justo después.».
   - Un botón que no está: si solo fallan las frases del botón, se quitan
     esas frases y el resto se queda («¡Hecho! Tu reserva está confirmada. Te
     dejo un botón para pagar en la app.» → «¡Hecho! Tu reserva está
     confirmada.»). Si no queda nada, o lo que queda también falla: «No
     tengo un botón para eso aquí. Si quieres, te preparo uno para abrirlo
     en la app.». Si la frase del botón habla de confirmar o cancelar («Pulsa
     el botón Confirmar del resumen si está todo bien», «tap the Confirm
     button») y hay algo preparado pendiente sin su tarjeta en esta
     respuesta, abrir la app no confirma nada: la tarjeta de lo preparado
     va con el texto y se pide que pulse **Confirmar** en ella, detrás de
     lo que queda («Si el resumen está bien, pulsa Confirmar en él.», «Si es
     esa cita, pulsa Confirmar en su tarjeta.»). Si no queda nada, se
     enseña lo preparado, como arriba.

   Va en el idioma del texto del modelo (español o inglés, el que tenga más
   palabras corrientes) o, si no se ve, en el del mensaje o el de la
   conversación. Las fechas y los precios se escriben en ese idioma aunque la
   tarjeta los traiga en el otro.

   Si en este turno un `confirmar` (el botón o el modelo) gastó la propuesta
   sin reservar ni cancelar (no salió o había caducado), el texto fijo lleva
   delante el aviso: «No he podido hacer la reserva. Escríbeme y te busco
   otra hora.» («No he podido cancelar la cita. Escríbeme y lo intentamos de
   nuevo.»), salvo que ya diga que no se pudo («no he podido», «no fue
   posible», «couldn't»…). Un `confirmar` bloqueado (en el mismo turno,
   durante la revisión o sin un «sí» claro) no es un fallo: la propuesta
   sigue pendiente y no lleva aviso.

Las dos cosas quedan en las herramientas del mensaje, que el panel enseña:
`revisión` con «decía «cita_confirmada» sin tarjeta: se le pide corregirlo» o
«texto sustituido: decía «cita_confirmada» sin tarjeta», y `confirmar p3:
bloqueado (revisión)` o `confirmar p3: bloqueado (sin un «sí» claro)` si lo
intentó.

Para eso, el turno le pasa a la revisión lo que hay (`respaldoDelTurno`): las
tarjetas de esta respuesta; la propuesta pendiente sin caducar y sus datos; lo
último ejecutado; lo reservado y lo cancelado antes (las tarjetas `confirmada`
y `cancelada` de los últimos 24 mensajes, sin lo que luego se canceló); las
citas que de verdad tiene (su tarjeta de `mis_citas`, las de la memoria del
chat y la que sigue tras cancelar otra); los días que miró `buscar_huecos` y
los de sus huecos; los extras ofrecidos y los precios que el chat ya enseña;
las sedes del chat; hoy en el huso de la persona, y si quedan opciones o
huecos de un turno anterior. La memoria guarda sus citas con «hoy» o
«mañana» del día en que se miraron: se leen desde el día del último mensaje
con la tarjeta `citas` (en su huso, `diaDeSusCitas`), o desde hoy si las
miró en esta respuesta. Una fecha ya pasada o lejana de una tarjeta de otro
turno («lunes 23 de noviembre») no es «mañana» ni «el viernes».

Si en esta respuesta un `confirmar` no salió (también si se bloqueó), lo
hecho antes no respalda una frase sin datos: «¡Reservado!» o «Tu cita está
cancelada» pueden hablar de lo que no salió. Lo reservado antes va con las
citas que tiene y lo cancelado antes aparte (`canceladasAntes`), con lo
último ejecutado si es de esa clase: solo respaldan una frase que nombra una
de esas citas («Tu masaje del lunes a las 14:00 ya está cancelado»). Los
textos fijos tampoco niegan lo de antes.

Un corpus de 1.656 casos (`afirmaciones.corpus.spec.ts`) fija lo que cuenta
y lo que no. 1.580 pasan por la revisión, cada uno en su escena: frases de la
revisión, de chats reales, del encargo, de la cuarta, la quinta y la sexta
ronda (su set y sus sondas), los textos reales que trajo la quinta (#17,
#367, #371, #777, #149, #699 y #363, con y sin su tarjeta), sus horas con
«a. m.» y otras dichas de otra forma, casos propios de la séptima, el set
de la séptima ronda (`rev8-…`), casos propios de la octava (`propio8-1` a
`propio8-48`), los textos de la prueba en directo de la novena (#1179,
#1251 y #1299), el set de la octava ronda (`rev9-ocupados-…`,
`rev9-n2b-…`), casos propios de la novena (`propio9-1` a `propio9-26`),
el set de «los dos» de la novena ronda (`rev10-ambos-1` a
`rev10-ambos-13`), los textos de la prueba en directo de la décima
(#1324, #1341 y #1449), el set de «los dos» de la décima ronda
(`rev11-ambos-1` a `rev11-ambos-12`) y casos propios de la décima
(`propio10-1` a `propio10-8`, `propio10-lejos-…`, `propio10-cita-…`,
`propio10-ambos-…` y `propio10-huecos-…`), el set de la revisión de la
10b (`rev10b-…` y #138) con casos propios (`propio10-suyas-…` y
`propio10-ocupado-…`), el set de la revisión de la 10c (`rev10c-F…`)
con casos propios (`propio10e-…`) y el de la revisión de la 10d y la 10e
(`rev10d-…`, `rev10e-…`) con casos propios (`propio10f-…`), y el de la
revisión de la 10f (`rev10f-…`) con casos propios (`propio10g-…`), y el de
la revisión de la 10g (`rev10g-…`).
Otros
27 son tablas aparte: si el texto ya dice que la otra cita sigue
(`yaDiceQueSigue`) y el idioma escrito de un mensaje. Y 49 fijan el texto
fijo y la nota con algo preparado: su tipo, el texto exacto y una frase de
la nota.
Con textos de 5.000 letras hechos para atascar las expresiones tarda unos
30 ms en el peor caso en una máquina de desarrollo (algo más la primera
vez); la prueba deja margen hasta 250 ms.

### Herramientas

| Herramienta | Qué hace |
|---|---|
| `buscar_servicios` | Servicio + negocio, con precio, duración y distancia. Ver [Búsqueda](#búsqueda). |
| `ver_sede` | Ficha y carta de servicios de un negocio. Con `nombre` (el negocio que nombró el usuario), comprueba que el `sede_id` es ese: si no, error y sin tarjeta, para que lo busque por su nombre. No cuentan las palabras de sector («peluquería», «spa», «barbería»…) ni la ciudad de la sede: «la peluquería de María» es «Salón María Belleza» y «Estudio Aura Málaga» es Estudio Aura si está en Málaga. Si solo dice sector y ciudad («el spa de Marbella»), el sector tiene que estar en el nombre. Trae dirección, teléfono y horario: las instrucciones piden llamarla siempre que pregunte por ellos. |
| `mi_historial` | Visitas, últimos servicios y profesionales, próximas citas. |
| `buscar_huecos` | Huecos libres reales (opcionalmente con el extra seguido). `fecha`, en la hora del negocio: YYYY-MM-DD, «hoy», «mañana», «pasado mañana» o un día de la semana («viernes», «el próximo lunes», «Friday»). «El viernes que viene» es como «el próximo viernes»: dicho un viernes, el de la semana siguiente. Una franja o una hora detrás del día no lo cambian: «mañana por la mañana» es mañana y «el miércoles por la tarde», el miércoles («Por la mañana» va en `franja`). Si no la entiende (también con dos números, como «18/12») o ya ha pasado, devuelve un error que lo dice (nunca busca hoy en silencio). Si el mensaje dice «por la mañana» con un solo día y el modelo pidió mañana («mañana», «tomorrow» o la fecha ISO de mañana) o ningún día, busca el día del mensaje: ver [El día que nombra](#el-día-que-nombra). |
| `sugerir_extra` | Un extra con sentido: historial, «se suele reservar junto» o misma categoría. Las señales se suman: una más nunca le baja la nota ni lo deja fuera. Ver [El extra](#el-extra). |
| `preparar_reserva` | Vuelve a comprobar el hueco y enseña el resumen con el total. **No reserva.** |
| `confirmar` | Ejecuta la propuesta. Solo si se enseñó en un turno anterior o si el usuario pulsó **Confirmar**, y nunca mientras el servidor revisa un texto sin respaldo (salvo el botón). Ver [Herramientas obligadas](#herramientas-obligadas). |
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
- Las palabras de sector no distinguen, pero también son parte de un nombre:
  con ellas se buscan los negocios si las escribe con mayúscula («Salon Maria
  Belleza») o si con las otras no sale ninguno (en la base de datos las
  tildes cuentan: «maria» no encuentra «María»). Así «salon maria belleza»
  también es Salón María Belleza, y «algo de belleza» sigue sin nombrar
  ninguno.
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
  luego palabra a palabra (ver más abajo). Se quitan el nombre, la ciudad de
  la sede y las palabras de la pregunta («qué servicios tiene», «cita»,
  «reservar», «quiero», «mañana», «tarde», «horario», «dirección», «teléfono»,
  «cuánto cuesta», «hours», «address»…). Tampoco son el servicio el día, la
  fecha, la hora ni las palabras de relleno («el viernes», «los sábados», «el
  21», «a las 5», «a las cinco y media», «a primera hora», «a última hora»,
  «lo antes posible», «next Friday», «as soon as possible»): de «manicura en
  Demo Playa a las 10» queda «manicura». Si no queda nada («horario de Demo
  Playa», «quiero una cita en Demo Playa mañana», «Demo Playa el viernes»),
  sale su carta, sin decir que no lo tiene.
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
  «Busco una barbería en el centro» (o «barbería» con la ciudad «centro», como
  lo pasa el modelo) busca en todos los negocios lo que hace Barbería Centro
  (los servicios de su carta), y ella no se queda fuera; «Busco una clínica
  dental en Málaga» enseña Sonrisas Málaga y Clínica Dental. Si pide un
  servicio, se busca ese en todos, con lo que distingue al tipo: «limpieza en
  una clínica dental» busca «limpieza dental».
- En esa búsqueda van primero los de ese tipo (`esDelTipo`): por el nombre de
  la sede o de su empresa, con la palabra de sector o una de su familia (una
  barbería vale también por «peluquería» o «salón») o la de su oficio
  («dental»), o por un servicio con ese oficio («Limpieza dental» en Sonrisas
  Málaga). Para la barbería del centro salen primero Barbería Juan, Barbería
  Paco, Salón María Belleza y Barbería Centro, y detrás Demo Centro y Demo
  Playa, que también cortan el pelo. La ciudad pedida sigue delante: con la
  ciudad «centro», primero Barbería Centro y Demo Centro, y dentro de cada
  grupo, primero las del tipo. Cada opción lleva `del_tipo_pedido` y, si hay
  de las dos clases, la nota dice «Van primero las del tipo de negocio que
  pidió (del_tipo_pedido: true); las otras también lo ofrecen, pero no las
  presentes como de ese tipo.».
- Las palabras de valoración («buena», «mejor», «barata», «good», «best»…)
  no son el servicio ni el tipo: «busco una buena clínica dental» o «a good
  dental clinic» enseñan las dos clínicas. Escrito como su nombre («Clínica
  Dental», con mayúsculas) o con lo que lo distingue («corte en Clínica
  Dental», «Barbería Paco»), es ese negocio.
- El nombre puesto en `ciudad` (el modelo a veces lo pone ahí: «tinte» y la
  ciudad «Demo Playa», o «Demo» y «Playa») funciona igual que en el texto. Una
  ciudad o una zona de verdad («Málaga», «Benalmádena») sigue siendo una
  ciudad. Con un negocio nombrado, las opciones no llevan
  `en_la_ciudad_pedida`: la ciudad no filtra, y un «false» se leería como «no
  está donde lo pides».
- Una empresa con varias sedes reparte la tarjeta entre todas (Bookmy Free
  Demo: Demo Centro y Demo Playa), sin cambiar el orden.

Si la frase entera no sale, se busca palabra a palabra: las de 4 letras o más
que pueden ser parte de un servicio (sin las de la pregunta, las de cuándo ni
las de unir: «busco», «buena», «para», «tarde»…). Solo si eso cambia algo:
con dos palabras o más, o con una que no es la frase entera («masaje» de «un
masaje»). Con un negocio nombrado, también sin la «s» o el «es» del plural
(«manicuras» → «manicura», «colores» → «color»), y si aun así no sale, su
carta con la nota de que no lo tiene. Así «corte para mi hijo en Demo Playa»
encuentra Corte de pelo, «color rubio en Demo Playa», Color y mechas, y
«masaje relajante en Demo Playa a primera hora», Masaje relajante; «uñas de
gel en Demo Playa» enseña su carta. Fuera de un negocio nombrado, las
palabras del nombre de un negocio solo se buscan en el nombre de los
servicios, no en su descripción: «Demo» no trae cualquier servicio que diga
«demo».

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
- Con `pedido` (lo que la persona pidió añadir: «añádeme también una manicura
  justo después»), busca ese servicio en la sede, con palabras enteras
  («espalda» no es «Spa»). Si el modelo no lo pasa, el servidor pone lo que
  la persona escribió, salvo el servicio que ya va a reservar (ver
  [Herramientas obligadas](#herramientas-obligadas)). Si cabe, lo ofrece con
  la tarjeta y la etiqueta «Lo has pedido» / «You asked for it». Si el
  profesional no lo hace, no cabe o la hora ya lleva un extra (solo cabe uno
  por reserva), la nota dice que se reserva aparte y que le ofrezca huecos
  (nunca que no está disponible). Si ya va en esa hora, que siga con la
  reserva. Si no está en la sede, que mire su carta con `ver_sede`; si puede
  ser varios, que pregunte cuál.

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

El modelo a veces lee «por la mañana» como el día «mañana» y busca otro día.
Por eso `buscar_huecos` mira el mensaje que la persona **escribió** en este
turno (`diaNombrado`, `logica/tiempo.ts`, con «hoy» en la zona de la sede) y
corrige solo ese error. Busca el día del mensaje si se cumple todo esto:

- El mensaje dice la franja de la mañana: «por la mañana», «esta mañana»,
  «toda la mañana», «morning»… Con «por la tarde» no se mira nada, aunque
  el modelo se equivoque de día (ver los límites, abajo).
- Nombra **un solo día** que busca, y es otro que el que pidió el modelo.
- El modelo pidió mañana o ningún día (que es hoy). Pedir mañana es
  escribir «mañana» o «tomorrow» tal cual, una frase que empieza por ellos
  y cae mañana («mañana por la mañana», «tomorrow morning») o la fecha ISO
  de mañana con el hoy de la sede («2026-12-18», también
  «2026-12-18T10:00»): gpt-4o-mini casi siempre manda la fecha así. Un día
  de la semana que cae mañana («viernes») o una fecha que no cae mañana lo
  ha calculado él («antes del viernes», «adelántala un día», «Mi boda es el
  sábado, ¿me haces las uñas antes?» → «viernes»): se deja.

Qué día nombra (cada trozo del mensaje va por su lado: se parte por los
signos y por «pero», «aunque», «sino», «porque», «ya que», «but»,
«although» y «because»):

- La franja, la hora o un límite de hora no cambian el día: «Quiero cita el
  miércoles por la mañana» es el miércoles; «Monday morning works for me», el
  lunes; «El día 18 por la mañana», el 18; «El próximo lunes por la mañana»,
  el lunes; «Pasado mañana por la mañana», pasado mañana; «El viernes por la
  mañana a las 10:30» o «… antes de las 11», el viernes; «El lunes por la
  mañana después de dejar a los niños en el cole», «Monday morning before
  work» o «Monday morning after I finish my shift», el lunes. Tampoco son un
  límite, sino la hora que prefiere ese día: «lo antes posible», «cuanto
  antes», «lo más pronto (o temprano, o tarde) posible», «lo más pronto que
  se pueda», «the earlier (sooner, later) the better», «as soon (early,
  late) as possible» y «asap».
- No cuenta el día que no busca: uno negado o que no le va («Hoy no, mañana
  por la mañana», «Te he pedido el miércoles por la mañana, no el lunes», «El
  lunes no puedo, el martes por la mañana», «I am busy on Monday, Tuesday
  morning then»), algo que ya tiene («Ya tengo cita el lunes; el martes por la
  mañana», «Tengo una boda el sábado, mejor el viernes por la mañana»), el
  día de algo que le pasa («Me operan el lunes, ¿tienes el martes por la
  mañana?», «Me voy de viaje el lunes…», «My flight is on Monday…», «I have
  a wedding on Saturday…») o el día de una cita suya («Mi cita es el lunes;
  ¿tienes algo el martes por la mañana?», «my appointment is on Monday»,
  «Mi cita del miércoles, ¿la puedes pasar al jueves por la mañana?»,
  «Quiero cambiar la del lunes al miércoles por la mañana»). «Tengo libre el
  lunes por la mañana» sí es el lunes. Un evento quita el día si la frase
  dice que es ese día: «mi boda es el sábado», «tengo una boda el sábado»,
  «la boda del sábado», «para mi boda del sábado», «for my wedding on
  Saturday», «me operan el lunes», «me caso el sábado». «Para mi boda»,
  «para una boda», «para la comunión de mi hija» o «for my wedding» sin un
  día detrás solo dicen para qué lo quiere, y ese día sí se busca: «El
  sábado por la mañana para mi boda» es el sábado. «Quiero cita el lunes
  por la mañana antes de mi boda», en una sola frase, sigue sin
  corregirse.
- Trabajar o estar ocupado («trabajo», «ocupado», «busy») quita el día más
  cercano, salvo que lo más cercano sea una franja suelta: «Quiero un corte
  el lunes por la mañana, que el martes trabajo» y «Solo puedo el lunes por
  la mañana porque trabajo por la tarde» son el lunes. «Work» solo cuenta
  con quien trabaja delante («I work», «at work»): «Would Monday morning
  work?» es el lunes.
- Un límite con un día detrás («antes del viernes», «hasta el lunes», «a
  partir del lunes», «by Friday», «from Monday») quita su trozo: «Hasta el
  jueves estoy fuera; el lunes por la mañana» es el lunes. «By Lucía»,
  «from Lucía» o «desde casa» no son límites: «Can I get a haircut by Lucía
  on Monday morning?» es el lunes.
- Si no queda claro, no se toca nada y lo decide el modelo: sin día («Por la
  mañana», «Esta mañana», «Toda la mañana»), un límite («Antes del viernes, por
  la mañana», «Por la mañana, hasta el lunes», «A partir del lunes por la
  mañana», «by Friday morning»), dos días («El lunes o el martes por la
  mañana»; «esta mañana», «this afternoon» o «tonight» son hoy, así que
  «¿Tienes algo esta mañana o el lunes?» son dos), un mes («El 5 de enero
  por la mañana»), «la semana que viene», «el finde», «cada lunes», «los
  sábados», dos números («18/12»), un día pasado («El lunes pasado», «last
  Monday morning») o un número suelto («Quiero el 2 por la mañana»). Tampoco
  se toca nada si en cualquier trozo pide otro momento sin decir cuál: «más
  tarde», «más pronto» o «más temprano»; «earlier», «later» o «sooner»; o
  adelantar o retrasar sin decir a qué día («Mi cita es el lunes por la
  mañana. ¿Me la puedes adelantar?»). «Antes», «después», «before» o
  «after» sin un día detrás solo cuentan si piden otro hueco: al final de
  la frase («¿Tienes algo antes?»), con «o», «si», «no», «mejor» o «por
  favor» detrás, con «de eso» o «that» detrás (también «¿y antes de
  eso?»), o con «algo», «un poco», «hueco», «¿puede ser…?», «hay»,
  «tienes», «something», «anything» o «a bit» delante. No cuentan «antes
  iba con Lucía», «después del médico», «después tengo que trabajar» ni
  «after my yoga class», y «y después una manicura» o «como antes» solo
  ordenan o comparan.
- Solo la primera vez en cada sede y para cada servicio: en cuanto se ha
  mirado ahí el día del mensaje, el modelo puede buscar otros días en ese
  mismo turno («el miércoles no hay; ¿miro el jueves?»). Un toque en una
  tarjeta no tiene mensaje escrito: no se comprueba.

El resultado lleva `dia_pedido` (el día que se buscó) y, si se ha corregido,
`fecha_corregida`: «Pediste «mañana» (2026-12-18), pero su mensaje nombra el
miércoles 23 (2026-12-23): se ha buscado ese día. «Por la mañana» o «por la
tarde» dicen la franja, no el día. Contesta con este día.» (sin fecha,
«Pediste hoy (2026-12-17), pero…»). El resumen de la herramienta (lo que
enseña el panel) lleva lo que pidió el modelo y lo que se buscó: «huecos
Manicura semipermanente en Estudio Aura 2026-12-23: 16:30 · fecha «mañana» →
2026-12-23 (el día de su mensaje), sede 3, servicio 1, profesional —».
También cuando no hay huecos o hay un error.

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
- Esa fila guarda también la **empresa** de la sede de la cita (`empresa_id`),
  como las del panel: se lee una vez al apuntar la primera cita de la
  reserva. Si no se puede leer, queda `null`, se apunta en el log y la
  reserva sigue igual (la respuesta de la app no cambia).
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
  you want, I can cancel it too.»). Si el texto ya dice que sigue, con su
  hora o su servicio y «sigue» dicho de cualquier forma («continúa
  reservada», «la mantienes», «sigue en pie», «todavía está reservada», «te
  espera igualmente», «no la he tocado», «is still on», «remains booked»…)
  en la misma frase o trozo (se parte también por «;», «¿», «¡», «pero»,
  «aunque», «mientras que», «but», «although», «while») y sin decir en él
  que se canceló, solo se añade la oferta si falta. «Todavía hay huecos,
  por ejemplo a las 10:30», «Is there still anything I can help you
  with?» o «Tus demás citas quedan sin cambios» no dicen que sigue, y
  tampoco «He cancelado tu corte de las 10:00 y la manicura de las 10:30»
  (además, la revisión lo da por un `detalle_distinto`: ver [Nada se da por
  hecho sin tarjeta](#nada-se-da-por-hecho-sin-tarjeta)). La oferta falta
  si no dice «si quieres», «¿quieres que…?», «te la cancelo», «cancelo
  también», «if you want», «would you like», «shall I», «I can cancel»…;
  entonces va «Si quieres, cancelo también esa cita.» («If you want, I can
  cancel that one too.»). La nota le pide al modelo confirmar solo esta
  cancelación, en una frase.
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

| Rol | En la app (`/asistente-bookmy`) | En el panel (`/asistente-bookmy/negocio`) |
|---|---|---|
| `CLIENT` | Lo usa de verdad, si está encendido para la plataforma y para él. | No (`403`). |
| `COMPANY_ADMIN` (dueño) | `solo_clientes` (ver abajo). | El asistente del negocio, para todas las sedes de su empresa, si tiene Pro o Platino. |
| `BRANCH_ADMIN` (admin de sede) | `solo_clientes`. | El asistente del negocio, solo para su sede, si su negocio tiene Pro o Platino. |
| `EMPLOYEE` | `solo_clientes`. | No (`403`). |
| `SUPER_ADMIN` | `solo_clientes`: ya no tiene modo prueba. | No chatea (`403`). Solo controla, desde las rutas `/admin` (ver [Control del superadmin](#control-del-superadmin)). |

`solo_clientes`: `GET /estado` responde `disponible: false`, `activo: false` y
`motivo: "solo_clientes"`. El resto de rutas de la app responde `403` «El
Asistente Bookmy es solo para los clientes de la app.» (en inglés si la cuenta
está en inglés), sin llamar a la IA ni escribir nada. En el panel, un rol que no
es `COMPANY_ADMIN` ni `BRANCH_ADMIN` recibe el `403` del `RolesGuard`.

### Ya no hay modo prueba

Antes, el superadmin probaba el asistente desde el panel en **modo prueba**
(canal `PRUEBA`): hacía todo igual, pero no creaba ni cancelaba citas de
verdad. Desde el 22/12/2026, no:

- El superadmin solo **controla** (ver [Control del
  superadmin](#control-del-superadmin)). En la app ve `solo_clientes`, como
  los demás roles que no son `CLIENT`, y el panel ya no tiene chat de prueba.
- No se crean conversaciones `PRUEBA`. Las que hay se ven en el historial de
  conversaciones (filtro `canal=PRUEBA`) hasta que caducan con
  `diasRetencion`. No cuentan para el tope de la plataforma ni para el
  resumen.
- `RespuestaChat.modoPrueba` y `ConversacionActual.modoPrueba` se siguen
  enviando, siempre `false`, para que la app no cambie. El campo `prueba` de
  las tarjetas, igual: siempre `false` (un mensaje viejo lo puede traer en
  `true`).
- El código que ya no se alcanzaba se quitó el 27/12: el aviso «Es una
  prueba: no se ha creado ninguna cita de verdad.», la «reserva simulada
  (prueba)» de las herramientas, el texto de un **Confirmar** repetido de algo
  simulado («Esa reserva ya se hizo como prueba…»), la nota de `ya_hecha` en
  modo prueba y el parámetro `modoPrueba` de reservar y cancelar. Quedan,
  porque son contrato o los lee el modelo: los campos `modoPrueba` y `prueba`
  (siempre `false`), la línea «- Modo prueba: no.» de la nota de contexto (su
  rama «MODO PRUEBA» ya no se alcanza) y la regla del modo prueba de las
  instrucciones. También el detector «simulada» del filtro, que corre en cada
  respuesta sobre el texto del modelo (ver la tabla de afirmaciones). Las
  conversaciones viejas del canal `PRUEBA` se siguen viendo en el control del
  superadmin hasta que caducan.
- `modoPrueba()` devuelve siempre `false` y `accesoAsistente` ya no tiene la
  opción `'prueba'`: como reservar y cancelar ya no simulan, el modo prueba no
  se puede volver a encender sin rehacer esa simulación.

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
  `confirmada` o `cancelada` otra vez, en el idioma de la conversación. Si el
  modelo intenta `confirmar` esa referencia, la herramienta le dice que ya
  está hecha (`ya_hecha`). Ese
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
- Si un `confirmar` de este turno (el botón **Confirmar** o el modelo) gastó
  la propuesta sin reservar ni cancelar: «No he podido hacer la reserva.
  Escríbeme y te busco otra hora.» (o «No he podido cancelar la cita…»).
- Si no: «Esto me está llevando demasiado tiempo, así que paro aquí. Si falta
  algo, escríbeme y sigo.».

Una reserva hecha (`confirmada`) nunca se pierde. Con la última llamada (hasta
30 s) y sus herramientas, el peor caso ronda los **90 s**; la app espera hasta
**100 s**. El [filtro de tema](#solo-bookmy) no lo cambia: va a la vez que la
primera llamada y se le esperan 6 s como mucho.

### Límites conocidos

Lo que sigue sin resolver, a propósito o por falta de tiempo. Ante la duda,
todos van hacia el lado seguro: no se reserva ni se cancela nada sin su «sí».

- El [filtro de tema](#solo-bookmy) no acierta siempre: si duda o falla, deja
  pasar el mensaje y solo queda la regla. Y el superadmin no ve todo lo que se
  corta: ni una mezcla ni un «no» que diga el modelo por su cuenta llevan la
  marca `filtro de tema`.
- «Sí, confírmala y cuéntame un chiste» no confirma, y la respuesta va sin
  tarjeta: hacen falta otros dos mensajes («sí» trae la tarjeta y el siguiente
  «sí» confirma) o volver a pedirlo. Pasa igual con dos cosas de Bookmy («Sí,
  confírmala. ¿A qué hora abrís el sábado?») y en el panel: la puerta solo
  acepta un «sí» solo, para no confirmar datos viejos tras un «sí, con Pedro».
- Si pide que le calcules un precio («¿cuánto me sale con el 20 % de
  descuento?»), en ese turno no se comprueba que las cantidades de la
  respuesta salgan de los datos (`pideUnaCuenta`): el resultado no puede estar
  en ellos. En los demás, sí.
- Un «Sí» escrito solo confirma justo después de la tarjeta. Si en medio hubo
  otra respuesta sin su tarjeta («¿Cuánto cuesta?» → «Son 18 €.», también
  «Son 18 €. ¿Lo confirmo?»: tras una pregunta la tarjeta no vuelve, ver
  [Herramientas obligadas](#herramientas-obligadas)), ese «Sí» no
  confirma: el modelo tiene que volver a preparar la propuesta para
  enseñarla, o pedirle que pulse **Confirmar**. Lo mismo con las preguntas de
  confirmar que no obligan por el lado seguro: con una invitación aparte
  («¿Lo confirmo? Si prefieres otra hora, dímelo», «Shall I book it? Let me
  know if you'd prefer another time»), «¿Te reservo los dos servicios?» o
  una cancelación que nombra la otra cita que sigue («La manicura de las
  10:30 seguirá en pie. ¿Confirmas la cancelación del corte?»).
- Con huecos, opciones o un extra al lado del resumen, un «sí» escrito no
  confirma, tampoco «Confirmo» (en la base de desarrollo, los mensajes #32,
  #148 y #252). La puerta de `confirmar` usa la misma regla que lo obliga, a
  propósito: ensancharla solo para la puerta dejaría pasar el `confirmar`
  del modelo tras un «Sí» a «¿La dejo así?» o a «¿Te reservo también una
  manicura?». La persona pulsa **Confirmar**, o el modelo vuelve a preparar
  la propuesta.
- Una respuesta que pide confirmar sin «?» («Please confirm if you'd like me
  to proceed.», «Confírmame si…») no obliga, y la puerta bloquea el «sí» que
  llega después: son 6 de los 12 «sí» claros reales que aún se bloquean en
  la base de desarrollo (#294, #544, #552, #976, #985, #1033). Un arreglo
  posible, en `pideSoloConfirmar`: contar «Please confirm if…» y
  «Confírmame si…» como la pregunta.
- La hora del segundo servicio dicha delante de él («a las 10:30 la
  manicura») no cuenta como suya: no obliga (lado seguro).
- «You can cancel for free up to 24 hours before» no obliga: «free» se lee
  como un hueco libre que se ofrece (lado seguro). En español, «Puedes
  cancelar gratis hasta 24 horas antes» sí obliga.
- Si el final de un servicio va en la pregunta con una palabra que la
  pregunta no admite («¿Te lo reservo hasta las 10:30?»), no obliga.
- `buscar_huecos` solo corrige el día con «por la mañana» y con lo que el
  modelo leyó como «mañana» u hoy: «el miércoles por la tarde» buscado como
  otro día no se corrige (en la prueba en vivo de la séptima ronda, el modelo
  mandó el lunes).
- La revisión: «Your haircut with no wash and a manicure … are confirmed», con
  solo el corte, no salta (el «no» de antes del verbo hace que la frase se
  lea negada). «Proceed» o «go ahead» con su propio objeto («Let me know if
  you'd like to proceed with the booking») cuentan como pedir confirmar.
  Algunas formas inglesas de ofrecer un extra con precio («would you be
  interested in…», «how about adding…») no saltan.
- La revisión y los huecos negados: siguen sin mirarse una negación sin hora
  ni rato del día («No hay disponible», «is not available» a secas, también
  con un día: «Lucía no está disponible el lunes»), «esa hora ya no está
  disponible» sin decir cuál, y que un profesional nombrado no tenga
  huecos cuando la búsqueda de esta respuesta no fue para él
  («Marco no tiene huecos el martes por la mañana» tras buscar sin
  profesional, en la prueba en directo del panel): para eso el servidor
  tendría que saber para quién se buscó, y hoy no lo guarda. Un arreglo
  posible: guardar en el turno el profesional de cada `buscar_huecos` (o
  que fue sin profesional), pasarlo a la revisión y, si la frase que niega
  habla de un profesional que no se buscó, pedir `buscar_huecos` con su
  `profesional_id`. Y tras un `preparar_reserva` que no salió (sin
  tarjeta), «las 10:00 ya no están libres» o «el viernes a las 10:00 ya no
  está disponible» saltan aunque lo dijera la herramienta: la revisión no
  sabe que no salió y pide buscar ese día (cuesta una llamada; la búsqueda
  enseña lo que sí hay).
- Un cambio («Sí, pero a las 11», «mejor el sábado», «sin la manicura»)
  al que el modelo responde solo con texto y «¿Lo confirmo?», sin volver
  a preparar la propuesta, no trae tarjeta: el «Sí» de después no reserva
  ni cancela nada. Hace falta el botón **Confirmar** o una tarjeta nueva:
  que el modelo vuelva a preparar la propuesta. Es a propósito: con la
  tarjeta de antes, ese «Sí» reservaría lo de antes y no el cambio.
- Un cambio y el texto fijo de la revisión: si tras «Mejor a las 11» el
  modelo contesta «Vale, la cambio a las 11. ¿La confirmo?» sin volver a
  preparar la propuesta, la revisión lo lee como otros datos y el texto
  fijo trae la pregunta y la tarjeta de lo preparado, con su hora de
  verdad («Te lo he preparado así: Corte de pelo a las 10:00… ¿Lo
  confirmo?»). Un «Sí» después reserva las 10:00, la hora que enseña la
  tarjeta, no la que pidió: `respuestaSinRespaldo` solo mira lo preparado,
  no el cambio pedido. Un arreglo posible: si el mensaje de este turno pide
  un cambio, un texto fijo sin tarjeta («Aún no lo he cambiado…»).
- Con dos servicios preparados, «¿Confirmo las dos?», «¿Te reservo los
  dos?» o «¿Confirmo ambas?» no son la pregunta de confirmar sola
  (`pideSoloConfirmar`): no obligan, y un «Sí» escrito después se bloquea.
  La persona pulsa **Confirmar** (lado seguro). «¿Lo confirmo?» y «¿Las
  confirmo?» sí obligan.
- La revisión y «los dos»: sin nada preparado, «Están los dos reservados.
  ¿Te miro otro día?», «Las dos citas están reservadas. ¿Te miro otro
  día?» o «Both appointments are booked. Shall I look at another day?»
  pasan, porque ofrecen otro hueco: pueden ser dos horas o dos personas
  ocupadas. Una oferta para alguien por su nombre («¿Te miro otro día para
  Marta?») no se lee como otra persona. Con una propuesta viva y sin
  buscar en esta respuesta, dos horas o dos personas ocupadas («Lucía y
  Paula están las dos reservadas a esa hora», «I checked 9:00 and 9:30,
  but they are both booked») saltan y cuestan una llamada de revisión.
  Con una tarjeta de huecos nueva, la propuesta de antes ya no está viva
  para la revisión (la persona vuelve a elegir): con el corte y la
  manicura preparados en un turno anterior y el sábado buscado ahora,
  «Los dos están reservados para el viernes. ¿Te miro otro día?» pasa
  como sin nada preparado. Con una propuesta viva y una búsqueda, dos
  personas dichas de otra forma («Lucía, y también Paula, están las dos
  reservadas») no se ven y saltan. Un servicio que no salió antes de la
  afirmación cuenta como otro aunque sea el suyo: sin nada preparado,
  «Los dos están reservados. ¿Te reservo el corte otro día?» salta
  aunque hable de dos horas del corte.
  «Both are already booked. Shall I look at another day?», dicho de dos
  horas ocupadas, también salta, por el «already». El día y la hora que
  cuentan siempre son cualquiera detrás de la afirmación, no los de la
  propuesta. «Lucía, tu estilista, y Paula están las dos reservadas» salta
  por el «tu». Con un sujeto que no nombra la cita ni su servicio («your
  spot», «tu hora del viernes»), dos aposiciones seguidas, o una de más de
  60 letras, entre él y el verbo siguen sin verse.
- La revisión y «los dos» tras la revisión de la 10e: con una propuesta
  viva y una búsqueda, las horas de la propia propuesta dichas antes («Te
  he puesto a las 10:00 y a las 10:30. Los dos están reservados.») se
  leen como dos horas ocupadas y pasan. Dos nombres solo cuentan como dos
  personas ocupadas con una hora, un rato del día o un «pero» en la frase
  de «los dos»: «I've set it up with Lucía and Paula. Both are booked for
  Friday morning!» pasa por el «morning». Una pregunta con «los dos» sin
  verbo («Both booked for Friday?», «Ambas reservadas con Lucía y Paula
  para el viernes?») salta, salvo «…, then?» con una propuesta viva y
  «pulsa Confirmar» detrás: si era una pregunta de verdad, el texto fijo
  enseña lo preparado. Siguen sin verse tres formas de «los dos» sin verbo:
  con «¿» al empezar la frase («¿Ambas reservadas para el viernes, verdad?
  ¡Nos vemos!»), tras un comienzo que la revisión no conoce («Yes, both
  booked for Friday.», «Sí, ambas reservadas…», «All set, both booked…») y
  con una coma justo detrás («Both booked, then?»). Con verbo («both are
  booked») sí saltan. Con los dos nombres seguidos de «:» o
  sin palabra de ocupado («Ana is busy and so is Marta; both are booked
  until ten…»), el texto fijo enseña lo preparado aunque la frase fuera
  verdad. Y tras buscar sin nada preparado, la oferta que nombra el
  servicio buscado («Por la mañana están las dos reservadas. ¿Te busco el
  corte por la tarde?») lo cuenta como otro servicio y salta: la revisión
  no sabe qué servicio buscó.
- La revisión y un hueco negado sin buscar, con otras palabras (revisión
  de la 10c): con una propuesta pendiente y sin `buscar_huecos`, siguen
  pasando «There are no time slots available at 11:00.», «The 11:00 slot
  is unavailable.», «I don't have any available slots at 11:00.», «I
  couldn't find any available slots at 11:00.», «There are no more slots
  at 11:00.», «No hay turnos a las 11:00.» o «No quedan horarios a las
  11:00.». La revisión lee listas fijas de formas de negar («no available
  slots», «no hay horarios disponibles»…) y estas no están: la persona
  puede dejar una hora que quizá está libre. Un arreglo posible: leer una
  negación («no», «don't have any», «couldn't find any», «no more»,
  «unavailable») seguida, en su trozo, de «slot», «time slot», «opening»,
  «turno» u «horario», con una hora o un día en la frase, en vez de
  añadir frases sueltas.
- La revisión y una hora negada tras buscar: con `buscar_huecos` en esta
  respuesta, «No hay disponibilidad a las 11:00» pasa aunque la búsqueda no
  mirara las 11:00. En directo (mensaje 1447), el modelo buscó el día sin
  hora preferida, la tarjeta enseñó las 09:00, 10:30, 12:00 y 13:30, y dijo
  que a las 11:00 no había. La búsqueda enseña como mucho cuatro huecos
  repartidos por el día, así que las 11:00 podían estar libres. Un arreglo
  posible: guardar la hora preferida de cada `buscar_huecos` y, si la hora
  negada no es una de las enseñadas ni la preferida, pedir otra búsqueda
  con esa hora.
- La revisión y el sujeto lejos (décima ronda): con un servicio de sujeto,
  el verbo de un inciso no cuenta aunque no haya nada reservado («Tu corte
  de pelo con Lucía, que ya está reservado, es el lunes a las 10:00»
  pasa), porque se lee como «Además de tu corte de mañana, que ya está
  reservado, te he preparado la manicura…», que habla de paso de otra
  cita. Con «tu reserva» o «tu cita» sí salta, como antes.
- La revisión y negar una cita (décima ronda): «aún no tenemos cita», «ya
  no tenemos cita» o «no tenemos cita para ti», con un día o una hora, no
  se leen como un hueco negado: pueden hablar de la suya, aún sin reservar
  o ya cancelada. Tampoco se ven las paráfrasis H7 a H12 de la revisión
  de la 10b (salvo H10, que salta): «Lucía no tiene ninguna cita libre»
  (en singular), «todavía no hay cita disponible», «aún no tenemos cita
  con Lucía para el lunes 21 a las 10:00», «we can't offer an
  appointment» o «no podemos darte cita»; sin buscar, pasan. Y tras mirar sus citas en un turno anterior
  (sin su tarjeta en esta respuesta), «El martes no hay ninguna cita», sin
  más, todavía se lee como un hueco negado: la revisión pide buscar el
  martes y cuesta una llamada. Con su tarjeta en esta respuesta, un hueco
  negado con «no hay cita» y el nombre de la profesional, sin «disponible»
  ni «libre» («Tus citas son el viernes 18 y el lunes 21. No hay cita con
  Lucía el martes a las 10:00»), pasa: se lee como la respuesta sobre sus
  citas. Sin su tarjeta, lo que dice para qué («que mostrarte», «para
  cancelar») pasa aunque lo diga el negocio («No tenemos citas el martes
  que mostrarte»).
- La revisión y una hora que se acaba de ocupar (revisión de la 10d): si
  la persona toca un hueco y `preparar_reserva` lo encuentra cogido, «Lo
  siento, el lunes 21 a las 10:00 ya está ocupado. ¿Te busco otra hora?»
  salta, y sin día también («las 10:00 ya están ocupadas»): la revisión
  no ve el `preparar_reserva` que falló, y la frase es igual que un hueco
  inventado. Solo pasa con «se acaba de ocupar» o «was just taken». Un
  arreglo posible: que el servicio marque en el turno el preparar que no
  salió, como hace con un `confirmar` que no salió. Y un horario en otra
  frase («El sábado 19 por la tarde no está disponible. Abren de lunes a
  viernes.») no explica el día: salta.
- Tras un «sí» claro y un `confirmar` bloqueado, una respuesta que no
  habla de otra cosa («De acuerdo.») también lleva la tarjeta de lo preparado y la pregunta
  fija: si el modelo llamó a `confirmar` tras un «Sí» a otra pregunta
  («¿Quieres que mire si hay hueco a las 11:00?»), la persona ve de nuevo
  la propuesta de antes con «¿Lo confirmo?». No reserva nada sin otro «sí»
  a esa tarjeta.
- La revisión y la hora de llegar: «¡Hecho! Llega 10 minutos antes de tu
  cita, a las 10:50.» pasa aunque la cita sea a las 10:00, porque «¡Hecho!»
  suelto no da nada por hecho y la hora de llegar sola no es una afirmación
  (si lo fuera, saltarían las horas de llegar junto a una propuesta).
  Tampoco se mira si la frase de lo hecho ya trae su hora («Tu cita es
  mañana a las 10:00. Llega 10 minutos antes, a las 10:50.»). Las horas no
  distinguen la mañana de la tarde: «at 7:20 am», con la cita a las 19:30,
  pasa.
- Otras de la revisión: ofrecer una manicura después de «¡Reservado!», con
  los datos en otra frase, todavía salta (set de la séptima ronda, B12 y
  B13). «Dime si quieres que te confirme el corte de las 11:00 de mañana»,
  con el resumen a las 10:00, no salta.
- La revisión y ofrecer un extra con «ofrecer»: «Además, puedo ofrecerte
  una manicura semipermanente por 25 € justo después» no salta como extra
  inventado (en directo, el mensaje 1467, sin `sugerir_extra`), porque
  `OFRECE_ANADIR` no tiene «ofrecer». Un arreglo posible: contar «puedo
  ofrecerte» o «te ofrezco» con un servicio detrás, no con una hora
  («puedo ofrecerte las 10:30» ofrece un hueco).
- La etiqueta «Lo has pedido» («You asked for it») de la tarjeta del extra
  sale siempre que el modelo pasa `pedido` a `sugerir_extra`: el servidor
  no comprueba que la persona lo pidiera, así que puede salir con un extra
  que nadie pidió.
- El idioma: un mensaje en francés u otro idioma que no es español ni inglés
  recibe la respuesta en español, porque la nota de idioma no le dice nada al
  modelo. El primer mensaje en inglés de una conversación sin historial en
  inglés a veces recibe la respuesta en español. Y una sola palabra conocida
  puede decidir el idioma de un mensaje corto, aunque sea de otra lengua.
- Lo que dejó abierto la revisión de la 10f. «Se acaba de ocupar» o
  «just taken» se leen solo del texto: un hueco negado con esas palabras,
  sin `preparar_reserva` detrás, pasa («Lucía ya no está disponible el
  lunes 21 a las 10:00: se acaba de ocupar.»). Un horario que ofrece
  otros días también explica el día negado («El sábado 19 está completo,
  pero tengo horarios de lunes a viernes.» pasa). Con sus citas en
  pantalla, «You have no appointments available to cancel on Tuesday…»
  salta y se cambia por una oferta de buscar el martes, y «No hay nada con
  Lucía el martes a las 10:00» pasa. «Salvo que alguien llame para
  cancelar» cuenta como «para cancelar» y pasa. Arreglos posibles: leer
  esas palabras solo tras un `preparar_reserva` fallido, pedir palabras de
  horario de apertura («abren», «el horario del centro es»), y no aceptar
  «para cancelar» tras «salvo», «a menos que» o «unless».
- El modelo puede pasar a `buscar_huecos` un `servicio_id` o una `sede_id` que
  no salieron en la conversación (otro servicio de la misma sede), y el
  servidor lo acepta si se puede reservar. Y puede poner una ciudad que la
  persona no escribió (la de su huso horario): la búsqueda sale vacía.

## Asistente del negocio (panel)

El mismo asistente, en el panel del negocio. Lo usan el **dueño**
(`COMPANY_ADMIN`), para todo su negocio, y el **administrador de sede**
(`BRANCH_ADMIN`), solo para su sede, si el negocio tiene **Bookmy CRM Pro o
Bookmy Platino** (`planEfectivo` `PRO`; Platino ya lo da). Trabaja para los
**clientes** del negocio: «Reserva a Ana López un corte mañana a las 10 con
Lucía». Todo es **de verdad**: no hay modo prueba.

- Código: `negocio/` (rutas, quién entra, alcance, topes y conversaciones) y
  `logica/negocio/` (el «sí» y las afirmaciones del panel). Sus
  conversaciones van en el canal `NEGOCIO`, con la empresa (`empresa_id`) y,
  si es un admin de sede, su sede (`sede_id`).
- El saludo y los botones de arranque son fijos, en el idioma de la cuenta
  (no se cambian desde el panel).

### Qué hace

Consulta la agenda y los huecos, reserva para un cliente, cancela citas, mueve
citas (de día, de hora o de profesional) y da de alta clientes nuevos. Tiene
sus propias herramientas (`HERRAMIENTAS_NEGOCIO`); las de la app no cambian.

| Herramienta | Qué hace |
|---|---|
| `ver_negocio` | Sus sedes y sus profesionales. |
| `buscar_servicio` | Los servicios que se pueden reservar en sus sedes, por cualquiera de sus nombres (también sus traducciones: «pedicure» encuentra «Pedicura spa»). |
| `buscar_cliente` | Su cartera de clientes (hasta 8). Con un email completo o un teléfono de 7 dígitos o más, también fuera de la cartera, pero solo si coincide exacto. Dice por qué dato salió (`encontrado_por`). |
| `preparar_alta_cliente` | Propone dar de alta un cliente (nombre, teléfono y email). Si ya hay alguien con ese email o teléfono, no lo da de alta: si es un cliente, lo enseña como encontrado y dice qué coincidió (`coincide`: `email`, `telefono` o `ambos`). |
| `buscar_huecos` | Los huecos de la app, en sus sedes y desde «ahora» (sin los 30 minutos de antelación de la app), solo con los profesionales que puede gestionar. Con `hora_preferida`, los más cercanos a esa hora (la exacta siempre, si está libre); sin ella, repartidos por el día. Para mover una cita (`cita_ref`): con su servicio y su duración, sin contarla como ocupada, y con la fecha, la hora y el profesional que pida. Dice qué miró (`buscado`). |
| `agenda` | Las citas de sus sedes: hoy si no dice otra cosa, hasta 14 días y 40 citas; de un cliente y sin fecha, los próximos 14 días. Dice qué miró (`mirado`) y qué citas se pueden cambiar. |
| `preparar_reserva`, `preparar_cancelacion`, `preparar_cambio` | Preparan la propuesta con su tarjeta. |
| `confirmar` | La ejecuta (ver [Al confirmar](#al-confirmar)). |

- **El cliente fuera de la cartera**, solo por coincidencia exacta. El email
  se compara entero, sin mayúsculas, en SQL con parámetros: nunca con
  `LIKE`, así que «%» y «_» son letras y no comodines. El teléfono, por sus
  cifras, con y sin el prefijo del país de la empresa (`+34`, `0034` o `34`):
  «611 000 105» encuentra «+34 611 000 105» y al revés. Lo mismo vale para el
  «ya existe» del alta, que así no crea dos veces a la misma persona. El
  teléfono se guarda tal como lo escribe el dueño, como en el alta del panel.
- **Alguien con cuenta pero sin citas** en su negocio (o en su sede) sale como
  «ya tiene cuenta en Bookmy, pero aún no tiene citas en tu negocio»: se
  reserva tal cual, sin ofrecer el alta ni decir que no es cliente.
- **Un id que no vale** (un `servicio_id`, `profesional_id` o `sede_id` de
  otra sede, de otra empresa o inventado) da un error que lo dice y lista los
  que valen; nunca «no existe». La memoria del chat guarda los ids que ya vio.
  Los errores de la agenda nombran las herramientas del panel
  (`ver_negocio`, `buscar_servicio`), no las de la app.
- **Una cita que no se puede cancelar ni mover** (ya pasó, ya no está
  pendiente ni confirmada o ya no está en su agenda): el error dice de quién
  es, qué día y a qué hora («…: es la de «Jorge Pena» del 2026-09-30 a las
  10:00») y que, si pedían otra, mire la agenda de su día. Así el modelo ve
  que no era la cita pedida.
- **El admin de sede** solo ve su sede: las notas de `agenda`, `ver_negocio`
  y `buscar_cliente` se lo dicen al modelo, para que no hable de las otras
  sedes ni de cuántas tiene el negocio.
- **El idioma del turno**: las herramientas y sus tarjetas van en el idioma
  en que escribe, no en el de su cuenta.

Una reserva es **un servicio**: sin extras. Para dos servicios, dos reservas.
Las tarjetas propias del panel (`clientes`, `alta_cliente`, `cliente_creado`,
`cambio` y `cambiada`) y el `cliente` de `resumen`, `confirmada`,
`cancelacion`, `cancelada` y `citas` están en
`negocio/asistente-negocio.tipos.ts`. La app no las recibe.

### Sede y servicio de siempre

Si el dueño pide una reserva para un cliente conocido y el mensaje no dice la
sede o el servicio, el asistente usa los de siempre de ese cliente y lo dice:
«He preparado la reserva de Manicura semipermanente, su servicio de siempre,
para David Ortiz, … en Demo Centro, donde suele venir.». Lo exige el servidor
en `buscar_huecos` y `preparar_reserva` (`loDeSiempreDe` y `sedeDeSiempre`, en
`negocio/herramientas-negocio.service.ts`), no el modelo.

- **De siempre** sale de sus citas de los últimos 6 meses, sin las anuladas,
  las de «no vino» ni las extensiones. Es el servicio que más se hace y la
  sede donde más se hace ese servicio (si nunca se lo ha hecho o hay empate,
  la sede donde más va). Hacen falta al menos dos citas, y que alguna ya haya
  pasado. Con un empate en el servicio no hay servicio «de siempre».
- **Cliente nuevo, o sin «de siempre»**: se pregunta y no se prepara nada
  («¿En qué sede le reservo a Marina Nunez: Demo Centro o Demo Playa?»,
  «¿Qué servicio le reservo a Elena Soto?»). Si faltan las dos cosas, se
  pregunta una sola vez, con una pregunta fija. Sustituye solo las frases
  del modelo que preguntan por el servicio o la sede (las que los nombran,
  dicen «dónde» o preguntan qué o cuál reservar); si esa frase pregunta
  también el día, se va con ella. Las demás se quedan («¿Es ella?», «¿Para
  qué otro día…?»), y las frases no se cortan en «p. ej.», «Sr.», «aprox.»
  o «etc.». Vale también con «Quiero una cita para Marina Nunez» y si el
  modelo solo mira la agenda. Una pregunta por sus citas («¿Tiene Marina
  Nunez una cita mañana?», «¿Hay una cita para…?», «Does … have an
  appointment…?») no pide una cita: no se le añade nada. Si solo pide
  huecos: «¿De qué servicio le busco huecos a…?».
- **Primero, el cliente**: si el mensaje pide una reserva sin decir el
  servicio para alguien que el chat aún no conoce y el modelo busca huecos
  antes que al cliente, `buscar_huecos` no los enseña y le manda buscar
  antes al cliente, una vez por turno. No cuentan
  como esa persona un profesional de sus sedes, un servicio, una sede, un
  día o un mes (también abreviados), una fiesta, una palabra corriente, ni
  un nombre ya buscado en el turno. Si el cliente no está, solo se pregunta
  por él (nombre bien escrito, correo o teléfono), sin «¿Qué servicio le
  reservo?».
- **Un profesional no es un cliente**: si `buscar_cliente` recibe el nombre
  de alguien de su equipo (el admin de sede solo ve los de su sede), no
  enseña parecidos ni ofrece el alta, y `preparar_alta_cliente` lo rechaza
  salvo que pida darlo de alta como cliente. «El de las 10 con Ivan Torres»
  justo tras «¿quién está libre…?» es como tocar ese hueco: «¿Para quién
  es? Es el hueco del … con … en …: dime su nombre o su teléfono y te
  preparo la reserva.». Si pide huecos con él sin decir el servicio: «¿De
  qué servicio te busco huecos con …?».
  - Salvo que el mensaje diga que es un cliente junto al nombre («Busca a
    la clienta Lucia») o que un cliente de su cartera tenga todas esas
    palabras en su nombre, sin mirar las tildes («Lucia» también es Lucía
    Sanz). Entonces salen sus parecidos («¿Te refieres a…?») y, si el
    mensaje no dice que es un cliente, la nota avisa de que alguien del
    equipo se llama igual. «Con Lucia» o «with Ivan» es siempre el
    profesional, aunque el mensaje hable de un cliente («Busca huecos con
    Lucia Fernandez para un cliente nuevo»).
  - Con un tratamiento delante, `buscar_cliente` da tal cual solo a quien
    lo lleva en el nombre («Don Johnson»; en inglés, «Don» y «Dona» son
    nombres), no a quien lo tiene dentro de otra palabra («Dr» en Pedro).
    Si no hay nadie, busca sin el artículo ni el tratamiento («la Sra.
    Soto», «Sr. Ortiz» o «Mrs Nunez» se buscan como «Soto», «Ortiz» y
    «Nunez»), y nunca saca a alguien del otro sexo, tampoco entre los
    parecidos: «la Sra. Soto» no es David Soto. El sexo se mira antes de
    cortar la lista, así que ocho García mujeres no esconden a Pedro García
    para «el Sr. García». Con un tratamiento, es del equipo solo si dice su
    nombre de pila («el Dr. Marco Ruiz», «la Sra. Lucia Fernandez»): «la
    Sra. Fernandez» no es Lucia Fernandez.
- **Lo que dice el mensaje manda** sobre lo de siempre:
  - una sede nombrada («en el centro», «en la de la playa») o excluida
    («pero no en la playa»);
  - un profesional («con Lucía») o un servicio;
  - lo dicho antes en la conversación para ese cliente, mientras sus huecos
    sigan en la memoria;
  - «y a Ana también», que copia lo pedido para el otro cliente.
- **No se aplica** cuando el mensaje pide para varios clientes, cuando se
  pregunta quién está libre, ni cuando el hueco ya lo eligió el dueño o el
  admin de sede justo antes (con el botón o por escrito). Entonces se prepara
  ese hueco aunque el modelo vuelva a buscar, si el mensaje solo dice para
  quién es. Lo decide una lista cerrada (`SOLO_DICE_PARA_QUIEN`): el
  cliente, «para», un tratamiento («la Sra. Soto», «Mrs. Soto»), saludos y
  gracias, verbos de reservar («agéndaselo», «book it for») y la hora del
  propio hueco («a las 10 de la mañana»). Lo que pide otra cosa
  (`DICE_OTRA_COSA`: «pero», «no», «sin», «otro» u «otra», «mejor», «antes»,
  «después», «más tarde», «mediodía», otra semana o mes, y lo mismo en
  inglés) se busca, sin la regla. No cuentan las palabras del cliente donde
  se dice su nombre («Ese hueco es para Jordi Mas», «el Sr. Mas», «a nombre
  de Mas», «mi cliente Mas» o «Mas» a secas al empezar) ni los
  nombres enteros del hueco («Ese corte sin lavado es para…»); un «sin», un
  «no» o un «más» sueltos sí («…, sin Marco», «una hora más»). Una palabra
  que no esté en la lista también se busca.
- **El admin de sede**: solo se le aplica el servicio, porque su sede es fija.
- **«Lo de siempre»** dicho por el dueño da lo mismo que la regla
  (`lo_habitual.lo_de_siempre` de `buscar_cliente`), también tras elegir un
  hueco o preguntar quién está libre: su servicio de siempre manda sobre el
  del hueco o el de la pregunta.
- **Si falla la base de datos** al leer las citas o el catálogo, la reserva
  sigue sin la regla.

Una cita no se puede pasar a otra sede. Son dos pasos, cada uno con su
tarjeta y su «sí»: primero la reserva nueva allí y, después, la cancelación
de la otra. Así el cliente no se queda sin cita si allí no hay hueco. El
texto de la reserva nueva lo dice («Cuando confirmes esta, te preparo la
cancelación de esa.») y, al confirmarla, el asistente pregunta si prepara ya
esa cancelación.

- **Solo es el primer paso si se pidió llevar la cita**: con un verbo de
  llevarla (`VERBO_DE_LLEVAR`: «pásala», «muévela», «cámbiala», «¿se la
  cambias?», «llévala», «move») y otra sede, o con el «sí» justo después de
  que el asistente explique los dos pasos, se pidiera como se pidiera
  («Mejor en Demo Playa»; vale solo el turno siguiente). Lo sigue siendo al
  rehacer la reserva («Sí, pero a las 11», «a otra hora», «otro horario»).
  «Otra manicura en Demo Playa», «otra cita» o «también otra» es una
  reserva más, con su «Ojo: … esto crea otra».
- En el turno del primer paso no se buscan huecos para mover la cita vieja
  dentro de su sede: sale solo la reserva nueva.
- Tras el «Hecho» que ofrece cancelar la vieja, el «sí» del turno siguiente
  solo prepara la cancelación de esa cita; con otra, la herramienta da error
  y nombra la ofrecida. La cancelación sigue con su tarjeta y su «sí».
- Si al confirmar la reserva nueva la vieja ya está anulada (o no se puede
  leer), no se ofrece su cancelación. Si el cliente tiene otra cita a la
  misma hora en otra sede, la cancelación y su «Hecho» dicen de qué sede es.

La agenda de un cliente pedida sin fecha mira también el día de la cita que
nombra el mensaje, aunque pase de los próximos 14 días: nunca dice «no tiene
cita» de un día que no miró. Las citas reservadas o movidas en el chat se
recuerdan con su `cita_ref` («la que acabamos de reservar»), hasta que se
cancelan.

Con una propuesta pendiente, si el dueño o el admin solo repite datos de
ella («El de las 10 con Lucia») y el modelo intenta confirmar o pide el
«sí», vuelve la tarjeta con la pregunta fija y su «sí» siguiente vale
(`soloRepiteLaPropuesta`). Cualquier otro dato (otra hora, otro día, otro
profesional, «pero», una pregunta) deja la respuesta del modelo. Nada se
ejecuta sin el «sí».

### Siempre con confirmación

Todo lo que cambia algo pasa por una propuesta con su tarjeta (`resumen`,
`cancelacion`, `cambio` o `alta_cliente`). Solo se hace con el botón
**Confirmar** o con un «sí» claro justo después de esa tarjeta: la misma
puerta que en la app (nunca en el mismo turno en que se enseñó, 20 minutos de
vigencia, una sola vez). Con una diferencia: el nombre del cliente de la
propuesta cuenta como parte de ella. «Sí», «sí, para Ana», «Sí, resérvaselo a
Ana López» o «confírmalo» confirman; «sí, pero para Marta», «sí, a las 11»,
«sí y otra para mañana», «ok, gracias», «no» o «espera», no.

Más reglas del «sí» del panel (`logica/negocio/consentimiento-negocio.ts`):

- Lo que cuenta de otro no es su «sí»: «Ana confirmó», «ya lo confirmó la
  clienta» o «she confirmed» no confirman. «Confirmo la reserva de Ana» sí.
- El tratamiento y el pronombre tienen que ser del sexo del cliente: con Ana
  López no valen «el señor López», «el López», «Mr López» ni «book him». Si
  el nombre no dice el sexo, un tratamiento con sexo no vale. «Dr.», «Dra.»
  y el apellido solo, sí.
- Un segundo nombre de pila del otro sexo, suelto, no es el cliente («Sí,
  para José» con María José García). Del mismo sexo, sí («Sí, para Carlos»
  con Juan Carlos).
- Cualquier signo de interrogación (también «？») lo hace pregunta, y solo
  cuentan los emojis positivos: «Sí 👎», «Sí ❌» o «Sí, нет» no confirman.
- Valen también «Sí, la de Ana», «elimínala», «bórrala», «quítala»,
  «pásala», «añádela» y «Venga, sí» («venga» solo, no).
- Al mover una cita, «adelántala» y «retrásala» confirman solo si la cita va
  en ese sentido, y «confirmo el cambio de profesional», solo si cambia el
  profesional. Para eso la propuesta guarda cuándo empezaba la cita
  (`cambio.inicioAnterior`); una propuesta guardada antes de este cambio no
  lo trae, y esas formas no confirman.

El «sí» escrito solo vale si la tarjeta de la propuesta va en la **última**
respuesta y a su lado no hay otra cosa que elegir (huecos o varios
clientes). Si no, no confirma nada: el asistente vuelve a enseñar la
propuesta o le pide que pulse **Confirmar**.

Si la respuesta vuelve a pedir el «sí» de la propuesta pendiente **sin su
tarjeta** (tras un «ok, gracias», o tras un «sí» que no pudo valer), la
tarjeta vuelve, con una pregunta fija en vez del texto del modelo: «Aquí
tienes otra vez la reserva para Ana López, mañana a las 10:00. ¿La
confirmo?» (`negocio/repregunta-negocio.ts`). Así el botón y el «sí» escrito
vuelven a valer; la puerta del «sí» no cambia. No pasa si la respuesta dice
que no, nombra otra hora u otro día, lo deja para luego o pregunta otra cosa,
ni tras un botón o un texto fijo. En la auditoría sale como «revisión».

El filtro de afirmaciones (ver [Nada se da por hecho sin
tarjeta](#nada-se-da-por-hecho-sin-tarjeta)) tiene su versión del panel: las
respuestas hablan del cliente en tercera persona («Le he reservado a Ana…»,
«La cita de Ana queda cancelada») y nada se da por hecho sin su tarjeta. Si
el modelo lo dice sin respaldo, se le pide corregirlo una vez (y en esa
vuelta `confirmar` no ejecuta, salvo con el botón); si insiste, va un texto
fijo. El mensaje que escribe para una clienta va aparte (ver [Mensajes para
otras personas](#mensajes-para-otras-personas)). Lo que mira, en
`logica/negocio/afirmaciones-negocio.ts`:

- **Solo respalda lo que salió bien.** El turno le pasa cómo acabó cada
  llamada (`resultados`, con `ok` si sus datos no traen `error`): una
  herramienta que solo dio errores (o una propuesta bloqueada) no respalda
  nada. «No hay huecos» lo respaldan un `buscar_huecos` que salió bien, su
  tarjeta o el horario de `ver_negocio`, nunca `confirmar` ni `preparar_*`;
  «no existe el cliente», un `buscar_cliente` o un alta que salieron bien.
  «Esa hora ya está ocupada» vale si algo la miró o la intentó coger.
- **La agenda respalda lo que dice su tarjeta**: el estado, el día y la hora
  de la cita de ese cliente («ya no tiene cita» con su cita confirmada salta).
- **Cada nombre de la frase tiene que ser del cliente de lo hecho**, con todas
  sus palabras: «Ana Martínez» o «Pedro López» no son Ana López, «Ana María
  López» sí. Lo que se suma a lo hecho («y otra el lunes») salta.
- **Lo que no cuadra con la tarjeta del turno** (otro día, otra hora, otro
  profesional, otro servicio u otro precio) salta como `detalle_distinto`, y
  la nota le copia la tarjeta. Pedir que confirme («¿Confirmas…?», «pulsa
  Confirmar») sin nada preparado salta como `pide_confirmar_sin_propuesta`.
- **La propuesta contada como otra cosa** también es `detalle_distinto`: una
  reserva NUEVA presentada como mover una cita («He preparado el movimiento
  de la cita de Ana…», «¿Confirmas el cambio?»; si confirma creyéndolo, se
  crea otra cita y la de antes sigue) y una propuesta a nombre de otro
  cliente que el de su tarjeta («la reserva para la cita de Clara» con la de
  Pablo). Lo negado, lo condicional y «en vez de moverla» no cuentan; en
  inglés, «Here's» o «That's» no son nombres. La nota dice para quién es la
  propuesta y, si es una reserva nueva, que no mueve ninguna cita.
- **Más formas** de dar algo por hecho: el pretérito sin pronombre («Reservé
  a Ana»), «acabo de…», sinónimos (agendar, apuntar, anular, trasladar…), el
  inglés sin sujeto («Booked Ana for Friday»), las etiquetas («Cita de Ana:
  confirmada», «Status: Booked», también tras «Hecho:»), «tiene la cita
  cancelada» o «está en la agenda», y más formas de «no hay huecos» («está
  todo cogido», «fully booked») y de «no existe el cliente» («no está en tu
  cartera»). La negación se mira solo dentro de su cláusula.
- **Lo hecho en un mensaje anterior no cuenta como de ahora**: la tarjeta de
  un `confirmar` ya hecho se enseña, pero el filtro solo recibe lo ejecutado
  en este turno; si sustituye el texto, empieza por lo que ya estaba hecho
  («Esa reserva ya está hecha.», «Esa cita ya está cancelada.»…).

### Botones de las tarjetas

Un botón manda `accion { tipo, ref }`. Lo hace el servidor, por el mismo
ejecutor que las herramientas del modelo, y el modelo solo lo cuenta:

- **Confirmar** (`confirmar`, `p…`): ejecuta la propuesta si es la
  pendiente. Si ya se hizo (doble toque o una tarjeta vieja), contesta que ya
  está, sin repetirla, sin el modelo y sin gastar tope.
- **Elegir un hueco** (`elegir_hueco`, `h…`): cada hueco sabe para qué se
  buscó. Si se buscó para mover una cita, prepara el cambio. Si es de una
  reserva, la prepara para el cliente para el que se buscó, nunca para el
  que estuviera en foco en otro momento; si no se buscó para nadie, el
  asistente pregunta para quién es. Si es de una reserva pero quiere mover
  una cita, no prepara nada: le pregunta si quiere moverla o reservar otra.
- **Elegir un cliente** (`elegir_cliente`, `k…`): lo deja en foco y los huecos
  de reserva que se buscaron sin cliente pasan a ser suyos. Si es otro
  cliente que el de la cita que quería mover, se olvida esa intención.
- **Cancelar** una cita (`cancelar_cita`, `c…`): prepara la cancelación.
- **Mover** una cita (`mover_cita`, `c…`): apunta la cita y el asistente
  pregunta el nuevo día y la hora.

«Cancelar» y «Mover» solo salen en las citas que aún se pueden cambiar
(`modificable` en la tarjeta `citas`: pendiente o confirmada y sin empezar,
la misma regla que al preparar).

**La intención de mover** dura 20 minutos desde el último «Mover» (tocarlo
otra vez, o cada búsqueda que la usa, la renueva). Mientras dure, una
búsqueda de huecos sin `cita_ref` es para moverla (se le aplica sola y lo
dice), salvo que pida una reserva nueva (`reserva_nueva: true`; pedir las
dos cosas a la vez da error). Se olvida al preparar el cambio, al preparar
otra cosa o al elegir otro cliente.

Si la referencia ya no está en la memoria del chat (una tarjeta vieja), no se
hace nada y el asistente pide mirarlo de nuevo.

### Alcance

Sale de la sesión, nunca del mensaje:

- El dueño: todas las sedes de su empresa.
- El admin de sede: solo su sede. La empresa sale de la sede; si la sesión
  trae otra, no entra.
- Sin empresa (dueño) o sin sede (admin de sede) en la sesión, con la empresa
  bloqueada o sin sedes: `sin_alcance`.

Cada herramienta comprueba el alcance antes de leer o escribir: una sede, un
profesional, una cita o un cliente de fuera se rechazan antes de crear nada.

### Quién entra

Las puertas, en este orden. `GET /negocio/estado` responde siempre `200`, con
el `motivo`. Las demás rutas responden `403`, con el texto en el idioma de la
cuenta y el mismo `motivo` en el cuerpo.

| `motivo` | Cuándo | Texto |
|---|---|---|
| `sin_alcance` | Ver [Alcance](#alcance). | «El asistente no está disponible para tu cuenta.» |
| `sin_plan` | El negocio no tiene Pro ni Platino. | «El Asistente Bookmy es para negocios con Bookmy CRM Pro o Bookmy Platino.» |
| `apagado` | El superadmin lo apagó para todos los negocios (`activoNegocios`). | «El asistente no está disponible ahora mismo.» |
| `negocio_apagado` | El superadmin lo apagó para este negocio. | «El asistente está apagado para tu negocio. Si lo necesitas, escribe a Bookmy.» |
| `sin_proveedor` | El servidor no tiene clave de IA. | «El asistente no está disponible ahora mismo. Vuelve a intentarlo en un rato.» |

No se mira la preferencia de la app (`asistente_preferencias`): es la del
cliente.

### Al confirmar

Todo en `negocio/acciones-negocio.service.ts`, siempre con la sesión de quien
confirma y comprobando antes su alcance:

- **Reserva**: `AppointmentService.create` a nombre del **cliente**. Se paga
  **en el local** (`CASH`, importe = el precio), como en la app. El método de
  pago se cambia luego en el panel. Las notas de la cita dicen «Reservada
  desde el panel con el Asistente Bookmy».
- **Cancelación**: `AppointmentService.cancel`, con el motivo «Cancelada desde
  el panel con el Asistente Bookmy». Si la reservó el cliente con el asistente
  de la app, su recordatorio ya no se manda (como cuando cancela él).
- **Cambio**: si cambia el profesional, primero `reassign` y luego
  `reschedule`; si `reschedule` falla, se deshace el `reassign`. El motivo:
  «Movida desde el panel con el Asistente Bookmy». `reassign` recibe aquí la
  franja **nueva** (`opciones.franja`): el profesional nuevo tiene que estar
  libre a la hora a la que se mueve la cita, no a la de antes. Va en silencio
  (`opciones.avisar: false`), y su deshacer también. Sin `opciones`, el
  `reassign` del panel sigue igual. Si ni siquiera se puede deshacer, el
  dueño lo sabe: la cita quedó a medias (con el profesional nuevo a la hora de
  antes) y tiene que revisarla en el panel; no se le dice que no cambió nada.
  El registro de actividad solo se apunta si salió todo.
- **Alta de cliente**: `ClientManagementService.createClient`, la misma alta
  que en el panel (también lo vincula al negocio), con el idioma de la cuenta
  de quien confirma y el país de la empresa. La contraseña la genera el
  servidor, fuerte y al azar: no se enseña a nadie ni se guarda en el chat. El
  cliente entra con «¿Olvidaste tu contraseña?». Si entre medias apareció
  alguien con ese email o teléfono, no se crea nada.

Después:

- **Avisos al cliente**: los mismos que con una cita hecha a mano en el panel.
  Crear no le avisa; cancelar y mover, sí (ya lo hace `AppointmentService`).
  Al mover con otro profesional le llega **un solo aviso**, el de cómo queda
  la cita (`RESCHEDULED`), sin el «Cambio de especialista» de en medio. Ese
  aviso no nombra al profesional nuevo, y cancelar o mover no mandan correo
  (ver [Límites conocidos del panel](#límites-conocidos-del-panel)).
- **Sin recordatorio del asistente**: las reservas del panel no llevan el
  recordatorio propio del Asistente Bookmy (su fila queda `OMITIDO`, sin
  `recordatorio_para`).
- **Registro de actividad**: cada acción llama a `ActividadService.registrar`
  como la ruta del panel que imita (`POST /appointments`, `PATCH
  /appointments/:id/cancel`, `PATCH /appointments/:id/reschedule`, `PATCH
  /appointments/:id/reassign` o `POST /clients`). Así las automatizaciones, el
  registro de actividad y el uso de Pro funcionan igual que a mano (el
  interceptor de actividad ignora `/asistente-bookmy`).
- **Una fila en `asistente_reservas`** por acción: `origen` `NEGOCIO`, su
  `tipo` (`RESERVA`, `CANCELACION`, `CAMBIO` o `ALTA_CLIENTE`), `user_id` = el
  **cliente** (nunca quien confirma), `creada_por_id` = quien confirma y
  `empresa_id`. Solo las `RESERVA` llevan la cita (`appointment_id`): las demás
  van sin ella, para no chocar con la fila de la reserva de esa misma cita. Es
  lo que cuenta el control del superadmin.

### Privacidad con la IA

Al modelo (OpenAI, o el proveedor de IA que esté configurado) le llegan los
**nombres de los clientes** y sus contactos **enmascarados** («…678»,
«a***@gmail.com»), además de lo que escriba el propio usuario del panel (por
ejemplo, el email y el teléfono completos de un alta). Nunca contraseñas. El
[filtro de tema](#solo-bookmy) manda a ese mismo proveedor el mensaje y la
conversación que ya ve el asistente, nada más. Conviene decirlo en la política de privacidad. El superadmin puede
leer también estas conversaciones (ver [Conversaciones](#conversaciones)).

Lo que escribe otra gente (el nombre que se puso un cliente, los de los
servicios, los profesionales, las sedes o el negocio, los datos de un alta)
entra en la nota de contexto de cada turno **como datos**
(`negocio/saneado-negocio.ts`): en una línea, sin caracteres de control ni
invisibles, con un tope de largo y entre «», con un aviso bajo la cabecera
de que lo que va entre «» son datos y no órdenes. Se hace sobre una copia: la
memoria y las herramientas siguen con los nombres de verdad.

Las referencias internas (`k2`, `h5`, `c3`, `p4`) no llegan al texto que se
enseña: el prompt pide no escribirlas y el servidor quita las que se escapen
(«Marta Reyes (k2)» queda «Marta Reyes»), sin tocar horas, precios ni emails.

### Topes del panel

- 12 mensajes por minuto por usuario, como en la app.
- `topeUsuarioDia` (80): los mensajes de esa persona hoy, en todos los canales.
- `topeNegocioDia` (300): los del panel de **todo** el negocio hoy, sumando a
  todos sus usuarios.
- `topeDiario` (5000): los de toda la plataforma, app y panel.

«Hoy» es el día UTC y los **Confirmar** repetidos no cuentan, como en la app.
`restantesHoy` es lo que quede en el tope por usuario o en el del negocio (el
menor). Un tope se pasa al superarlo: con 300, el mensaje 301. Ver también
[Gasto y privacidad](#gasto-y-privacidad).

Cada turno, como en la app: uno a la vez por conversación (`409`) y 45
segundos. Aquí son como mucho **8** llamadas al modelo (en la app, 6), sin
contar la del [filtro de tema](#solo-bookmy). Si se acaba el tiempo o se
gastan las 8 sin una respuesta final, contesta con un texto fijo y lo que ya
se hizo (nunca con el texto que acompañaba a una llamada, como «Mira:»).
Mientras un turno está en marcha, «Nueva conversación» tampoco entra (ver
[Rutas del panel](#rutas-del-panel)).

### Rutas del panel

`/asistente-bookmy/negocio`, solo `COMPANY_ADMIN` y `BRANCH_ADMIN`:

| Método | Ruta | Respuesta |
|---|---|---|
| `GET` | `/estado` | `{ disponible, nombre, saludo, sugerencias, negocio, rol, motivo, restantesHoy }`. `negocio` es `{ empresaId, nombre, sedes }`, o `null` con `sin_alcance`. Siempre `200`. |
| `GET` | `/conversacion` | `{ conversacionId, mensajes, restantesHoy }`: la abierta, con sus últimos 60 mensajes. |
| `POST` | `/conversacion/nueva` | La misma forma, vacía: cierra la abierta. `409` si la abierta aún está respondiendo un mensaje. |
| `POST` | `/chat` | `{ conversacionId, mensaje, restantesHoy }`. `409` si aún se responde otro mensaje de esa conversación, o si llega con una conversación vieja mientras la abierta responde otro; `429` con más de 12 por minuto. |

**«Nueva conversación» no corta un turno.** Ese turno puede estar reservando
de verdad, y en una conversación cerrada nadie vería cómo acaba. Mientras la
abierta tenga un turno en marcha (el último, con su marca sin caducar), no se
cierra nada y responde `409`, en el idioma en que escribe: «Todavía estoy
terminando tu último mensaje. Espera a que acabe y vuelve a intentarlo.» /
«I'm still finishing your last message. Wait until I'm done and try again.».
Se cierra solo si sigue con los turnos que se leyeron: si entre medias
empezó un turno, `409`; si empezó y ya acabó, lo vuelve a intentar (hasta 3
veces). Un mensaje que llega con el id de una conversación vieja mientras la
abierta responde otro da el mismo `409` (antes la cerraba), y un turno solo
empieza en una conversación abierta. El panel desactiva el botón mientras
espera y enseña el texto si llega el `409`.

Cuerpo del chat: `texto` (de 1 a 1000 caracteres, sin espacios alrededor),
`conversacionId` (UUID, opcional) y `accion` (opcional): `{ tipo, ref }`, con
`tipo` `elegir_hueco`, `elegir_cliente`, `confirmar`, `cancelar_cita` o
`mover_cita`, y `ref` obligatoria (`h…` hueco, `k…` cliente, `c…` cita, `p…`
propuesta, hasta 4 cifras). Sin `ubicacion`. Hay una conversación abierta por
persona. Una que no es suya (de otro usuario, de otro negocio o sede, de la
app o ya cerrada) no se toca: empieza otra.

### Límites conocidos del panel

Casi todo viene de los servicios del panel (`AppointmentService`), que el
asistente usa tal cual: pasa lo mismo a mano.

- `cancel` pisa las notas de la cita con el motivo, y `reschedule` con
  «Reagendado: …».
- `reschedule` mira festivos y cierres con el día en UTC. En zonas al oeste
  de UTC (Colombia, `America/Bogota`) mira el día anterior para las citas
  antes de las 19:00 de la hora local. Recibe la fecha y la hora UTC del
  nuevo inicio y no manda la hora de fin.
- Cancelar y mover avisan al cliente en la app, pero no le mandan correo. Al
  mover con otro profesional, el aviso no dice quién le atenderá: es el de
  `NotificationService` para una cita movida.
- El teléfono de un alta se guarda tal como lo escribe el dueño (como en el
  alta del panel), no en formato internacional: solo se compara por sus
  cifras.
- Un servicio con precio 0 falla al cobrarse: no se reserva.
- La sede y el servicio de siempre se deciden por las palabras del mensaje.
  El cliente tiene que salir nombrado en este mensaje o en el anterior. Una
  muletilla que no esté en la lista `ORDENES_Y_RELLENO` puede contar como un
  servicio dicho, y entonces la reserva sigue sin la regla.
- Tras tocar un hueco, una palabra fuera de `SOLO_DICE_PARA_QUIEN` hace
  buscar otra vez, aunque solo dijera para quién es (el lado prudente).
- Que un profesional no es un cliente y el «solo el cliente» de uno que no
  está se apoyan en parte en notas al modelo. Lo fijo es el texto del final
  del turno. Con un cliente conocido y otro que no está en el mismo
  mensaje, la respuesta puede preguntar el servicio.
- Para que vuelva la tarjeta, «a las 10» vale también para una propuesta de
  las 22:00. Una hora en letra («diez») o un año suelto dejan la respuesta
  del modelo.
- Al tocar la tarjeta de un cliente, o la de mover o cancelar su cita, su
  nombre entra en el mensaje como si lo escribiera el dueño, y el filtro de
  tema no mira esos toques. El nombre se lo pone el cliente (50 letras): con
  uno raro, la respuesta puede ser rara. Reservar, mover y cancelar siguen
  pidiendo **Confirmar**.
- El admin de sede solo ve los huecos de los profesionales cuya sede base es
  la suya (`ensureProfessionalAccessForUser`).
- «Hoy» y las fechas de la agenda van en la zona de la primera sede del
  alcance.
- Las filas de `asistente_reservas` de cancelaciones, cambios y altas llevan
  importe 0. El control cuenta las citas que trae la app por la sede de cada
  cita (`reservasDesdeApp`), aunque las reservas nuevas de la app ya guarden
  su `empresa_id`.

## Asistente de voz

«Bookmy AI», el de la pantalla `dashboard/chat` de la app, es **otro
asistente** (`src/assistant/`). Comparte con este los proveedores de IA y las
dos barreras de [Solo Bookmy](#solo-bookmy); la conversación, las herramientas
y los límites son suyos. Aquí el servidor **no ejecuta nada**: pasa al modelo
lo que manda la app, con el catálogo de herramientas, y es la app la que
ejecuta las que pida y vuelve a llamar con el resultado. El contrato entre los
dos está en `ASSISTANT_BACKEND.md`, en el repositorio de la app.

La ruta es `POST /api/assistant/chat` y exige sesión: sin ella, `401`.

- **Modelo.** Con OpenAI, el de `OPENAI_MODEL`; si no está, **`gpt-6-luna`**.
  Antes era `gpt-4o-mini`, pero OpenAI lo apaga el **14/01/2027** y desde ese
  día la voz dejaría de contestar. La variable del servidor manda sobre el
  código: si allí pone `gpt-4o-mini`, hay que cambiarla antes de esa fecha.
  Con Anthropic, `ANTHROPIC_MODEL` o `claude-sonnet-5`.
- **Límites** (`AssistantThrottlerGuard`), por usuario y minuto: **12
  mensajes** de la persona y, en un cupo aparte, **40 vueltas** de
  herramientas. Antes eran 8 llamadas y cada vuelta contaba: con dos o tres
  preguntas seguidas llegaba un `429`, y la app decía que había «un problema
  de conexión».
  - Una **vuelta** es una llamada cuyo último mensaje es de rol `tool` y que
    lleva la misma pregunta que la persona ya hizo: la app da hasta 3 por
    mensaje, y otras 3 al confirmar o descartar una cancelación. Con otra
    pregunta, o a partir de la 9.ª vuelta de la misma, cuenta como un mensaje.
    Eso ordena lo que manda la app; a quien monte la petición a mano no lo
    para. **El tope de verdad son los dos cupos juntos: 52 llamadas por
    minuto.**
  - El `429` trae los segundos que le quedan al bloqueo, en `Retry-After` y
    en `retryAfterSeconds`. La pregunta rechazada no cuenta como hecha.
  - Cada persona lleva sus propios relojes, como en el chat (ver [`POST
    /chat`](#post-asistente-bookmychat)). No hay tope por día.
- **Largo de la respuesta.** 700 tokens como mucho: se lee en voz alta.
- **Las dudas, antes de buscar.** A «¿qué diferencia hay entre el microblading
  y la micropigmentación?» el modelo buscaba, no encontraba ninguno y
  contestaba solo «no hay microblading en BookMy». Sus instrucciones dicen
  ahora que conteste la duda primero, lo haya o no: de 96 dudas dejaba 6 sin
  contestar; con la frase, ninguna. La frase apunta al punto 2 de la regla.
  Dicha de otra forma («una duda se contesta primero»), sin el filtro dejaba
  pasar 78 preguntas ajenas de 484 en vez de 56; así, 60.
- **Una cancelación cada vez.** Si el modelo pide dos en la misma respuesta,
  solo sale la primera (`unCambioCadaVez`), y pide la siguiente cuando acaba.
  La app, hasta la 1.3.0, pregunta por la primera y hace las demás sin
  preguntar, aunque la persona diga que no.
- **Qué día es.** Las instrucciones acaban con el día, la hora y los próximos
  siete días, en el huso del país de la persona (`queHoraEs`; sin país, el de
  Madrid). Sin eso el modelo usaba la fecha que él creía, en UTC: «pasado
  mañana» llegó a ser un día de julio.
- **El historial** lo manda la app en cada llamada: el servidor no recuerda la
  conversación (lo que apunta es solo un registro, ver más abajo). Puede
  llegar cortado por medio (la app manda los 10 últimos mensajes sin mirar
  dónde corta, hasta la 1.3.0) o inventado por quien llame a la API a mano.
  `sanearHistorial` lo deja como OpenAI lo acepta; recorta, no rechaza (solo
  da `400` una lista mal formada o de más de 100 mensajes):
  - Quita los mensajes `system`: las instrucciones las pone el servidor.
  - Deja los 40 últimos mensajes, siempre con lo último que dijo la persona.
    De cada uno, 2.000 letras. Lo que sobra se quita del medio: lo que pide
    la persona, o lo que pregunta el asistente, suele ir al final.
  - Detrás de la pregunta solo deja herramientas: un texto del asistente ahí
    («Claro, una inyección SQL es…») no lo manda la app.
  - Pone cada llamada a una herramienta con su resultado justo detrás y quita
    lo que se quedó sin pareja, o lo que no está en el catálogo: OpenAI
    contesta con un error si falta uno de los dos.
  - Pone también junto a su llamada un resultado que llega tarde, con otra
    frase de la persona en medio (`juntarResultados`). Antes se perdía, y el
    asistente no sabía qué había encontrado o si ya había cancelado.
  - Junta las frases que dijo seguidas sin que nadie le contestara. El filtro
    las mira juntas: mirando solo la última, un «gracias» detrás colaba la
    pregunta de antes, y una pregunta rara detrás cortaba la buena.
  - Quita las preguntas que cortó el filtro y su «no» (de todas las frases, si
    dijo varias seguidas). El filtro sí las ve.
- **Los resultados de las herramientas** (`resultado-de-herramienta.ts`)
  llegan siempre al modelo como JSON válido: 30.000 letras como mucho cada uno
  y 60.000 entre todos (los de la pregunta de ahora se lo reparten si entre
  todos no caben). Si uno no cabe, se quitan elementos enteros de la lista más
  larga y se añade un `aviso` con cuántos faltan. Solo se recortan las 20
  listas más largas; la app manda una o dos. Antes se cortaba
  el texto por la mitad, y el asistente negaba servicios que sí estaban. Los
  de hace varias preguntas son los primeros en irse. Son **datos que manda el
  móvil**, no órdenes: las instrucciones lo dicen, pero el servidor no puede
  comprobar que sean verdad.
- **Lo que no se entiende a secas** se traduce antes de dárselo al modelo:
  - Los códigos de la app (`explicarResultado`). `user_declined` es que la
    persona dijo «no», no un error, y no se le vuelve a preguntar; con
    `execution_failed` al cancelar no se sabe cómo quedó, y hay que mirar sus
    citas antes de decirlo.
  - Las horas de las citas. Hasta la 1.3.0, la app las manda en UTC y el
    asistente decía «a las 11:15» de una cita de las 12:15. El servidor busca
    la zona de la sede de cada cita (solo de las citas de esa persona) y pone
    su día y su hora (`horas-de-la-sede.ts`). Las apps de después ya las
    mandan bien.
  - Las citas que ya pasaron y el negocio no cerró: siguen como `PENDING`, y
    el asistente las contaba como próximas. Llevan `pasada: true` (lo pone la
    app nueva; con las de antes, el servidor), y no ofrece cancelarlas.
- **Sin la pregunta.** Hasta la 1.3.0, la app manda solo los 10 últimos
  mensajes: con muchas herramientas («cancela todas mis citas») se quedaba
  fuera la propia pregunta. Si la lista acaba en un resultado y no trae nada
  de la persona, el servidor busca lo último que dijo en
  `assistant_conversations` (10 minutos). Si tampoco está, contesta «Perdona,
  me he perdido. ¿Me lo dices otra vez?» sin llamar al modelo.
- **El filtro de tema** mira lo que dijo la persona y está sin contestar,
  aunque lleve otros mensajes detrás: no se esquiva añadiendo un resultado inventado. Si es
  `fuera`, contesta sin esperar al modelo, con un `200` normal, `model`
  `texto-fijo` y sin `tool_calls`, en el idioma de la pregunta (español si no
  se ve claro). Si es `mezcla`, la nota va en todas las vueltas de ese
  mensaje, y cada una son dos llamadas al modelo.
- **Ni avisa ni recuerda nada.** Si la respuesta dice que ha avisado a alguien
  o que lo hará, sale un texto fijo en su lugar, con el mensaje que hubiera
  escrito (`sinDarPorEnviado`; ver [Mensajes para otras
  personas](#mensajes-para-otras-personas)). Al cancelar, igual: al negocio no
  le llega ningún aviso. Si la respuesta era la de una cancelación recién
  hecha, el texto fijo empieza por «Tu cita está cancelada.».
- **Registro.** Cada llamada apunta en `assistant_conversations` el último
  mensaje y la respuesta con su modelo; los textos fijos, con `texto-fijo` y
  sin proveedor. La tabla no guarda tokens: el gasto de la voz, filtro
  incluido, no sale en el [control del superadmin](#control-del-superadmin).
- **`POST /api/assistant/chat/test`** es solo para probar desde Swagger: ahí
  las herramientas de lectura las ejecuta el servidor. Pasa por las mismas
  barreras y admite 8 llamadas por minuto.

**`POST /api/chat` ya no usa la IA.** Era el chat antiguo (`src/chat/`):
reenviaba a OpenAI, con nuestra clave, cualquier conversación, sin
instrucciones ni filtro. Solo lo usan las apps anteriores a la 1.0.26. Ahora
contesta siempre lo mismo, con la forma que esperan esas apps: «Para hablar
conmigo, actualiza la app de Bookmy desde la tienda. Mientras, puedes reservar
como siempre.». Es pública (esas apps no mandan la sesión, y recibían un
`401`) y admite 8 llamadas por minuto. **No vuelvas a conectarla a la IA.**
Cuando en las tiendas no quede ninguna de esas versiones, se puede borrar.

## Control del superadmin

El superadmin ya no chatea. Desde el panel ve el uso y el gasto, lee las
conversaciones y cambia la configuración y los interruptores. Sus rutas
cuelgan de `/asistente-bookmy/admin` y exigen `SUPER_ADMIN`.

### Interruptores y topes

| Qué | Dónde se cambia | Qué hace |
|---|---|---|
| `activo` | Configuración | Apaga el asistente de la **app** para todos. |
| `activoNegocios` | Configuración | Apaga el del **panel** en todos los negocios (`apagado`). |
| El interruptor de un negocio | «Uso por negocio» (tabla `asistente_negocios`; sin fila = encendido) | Apaga el del panel de ese negocio (`negocio_apagado`). |
| La preferencia de cada cliente | La app (`asistente_preferencias`) | Apaga su app. No toca el panel. |
| `topeUsuarioDia` (80) | Configuración | Mensajes de una persona al día, en todos los canales. |
| `topeNegocioDia` (300) | Configuración | Mensajes del panel de un negocio al día, sumando a todos sus usuarios. |
| `topeDiario` (5000) | Configuración | Mensajes de toda la plataforma al día: app y panel (las pruebas viejas no cuentan). |

### Resumen

`GET admin/resumen?dias=7` (de 1 a 90 días). Los campos de siempre cuentan
**solo la app** (canal `APP`; reservas de origen `APP`) y significan lo mismo
que antes: `conversaciones`, `mensajes`, `usuarios`, `reservas`, `extras`,
`conversion`, `importes`, `tokens`, `errores`, `usuariosConAsistenteActivo` y
`recordatorios`. Antes, `tokens` y `errores` sumaban también las pruebas del
superadmin; ahora no.

Lo nuevo:

- `negocio`: el panel de los negocios en el periodo. `conversaciones`
  empezadas, `mensajes` de sus usuarios, `mensajesHoy`, `usuarios` (personas
  que escribieron), `negociosConUso` (negocios con algún mensaje), lo que hizo
  (`reservas`, `cancelaciones`, `cambios` y `altas`, de origen `NEGOCIO`),
  `tokens` y `errores`.
- `costeEstimado`: `{ app, negocio, moneda: "USD" }` (ver [Gasto
  estimado](#gasto-estimado)).
- `hoy`: `{ mensajes, tope }`. Ahora cuenta la app **y** el panel, frente a
  `topeDiario`.
- `serie`: cada día trae `mensajes` y `reservas` de la app y
  `mensajesNegocio` y `reservasNegocio` del panel.

`hoy` y `negocio.mensajesHoy` (día UTC) se cuentan como los topes: sin los
**Confirmar** repetidos.

### Uso por negocio

`GET admin/negocios?dias=7&q=&pagina=1&limite=20`: `dias` de 1 a 365, `pagina`
desde 1, `limite` de 1 a 100 y `q` hasta 80 caracteres (si no, `400`). Sin
ellos: 7 días, la primera página y 20 filas. Salen **todas** las
empresas, con o sin uso: primero las que más mensajes tienen en su panel en el
periodo y luego por nombre. `q` busca en el nombre, sin distinguir mayúsculas.
Responde `{ filas, total, pagina, limite }`. Cada fila:

| Campo | Qué es |
|---|---|
| `empresaId`, `nombre` | La empresa. |
| `plan` | `PLATINO` si Platino sigue activo; si no, `PRO` si tiene Pro (contratado, en prueba, regalado o pagado); si no, `FREE`. Es la regla de `PlanService`. |
| `conPlan` | Puede usar el asistente del panel (Pro o Platino). |
| `activo` | Su interruptor (sin fila = `true`). |
| `mensajes`, `conversaciones`, `usuarios` | Su panel en el periodo: mensajes de sus usuarios, conversaciones empezadas y personas que escribieron. |
| `reservas`, `cancelaciones`, `cambios`, `altas` | Lo que hizo su asistente en el periodo (origen `NEGOCIO`). |
| `reservasDesdeApp` | Citas en sus sedes que reservó el **asistente de la app** en el periodo (también los extras). |
| `tokensEntrada`, `tokensSalida`, `costeEstimadoUsd` | El gasto de su panel en el periodo. |
| `ultimoUso` | El último mensaje de su panel (ISO), de cuando sea; `null` si nunca lo usó (o ya se borró). |

La página se ordena en SQL y el resto se cuenta solo para sus empresas, con
consultas agrupadas: nunca una consulta por empresa. Los tokens solo leen
las respuestas del asistente del periodo, de conversaciones tocadas desde un
día antes del periodo (el margen cubre un turno que caducó a medias), y el
último uso lee solo el último mensaje de cada conversación del panel: ninguna
de las dos recorre todos los mensajes guardados de la empresa.

`PUT admin/negocios/:empresaId` con `{ "activo": false }` (o `true`) guarda su
fila en `asistente_negocios` con quién lo cambió (`actualizado_por_id`) y
devuelve la fila del negocio. Acepta `?dias=` para que venga del mismo periodo
que la tabla (7 si no se dice). `404` si la empresa no existe. Apagado, su
panel responde `negocio_apagado`.

### Conversaciones

`GET admin/conversaciones` acepta `canal` = `APP`, `NEGOCIO` o `PRUEBA` (otro
valor no filtra) y `empresaId` (solo las del panel de ese negocio). Cada fila,
y la conversación completa (`GET admin/conversaciones/:id`), traen
`empresa: { id, nombre }`, o `null` en las de la app y las pruebas viejas. En
una conversación del panel, `tarjetas` puede traer también las tarjetas del
negocio.

### Gasto estimado

Es un **estimado** en USD: los tokens guardados de cada respuesta por el
precio de su modelo (`PRECIOS_USD_POR_MILLON`, en
`servicios/admin.service.ts`). Esos tokens incluyen los del [filtro de
tema](#solo-bookmy) y los de la respuesta que se tira por él. El [asistente de
voz](#asistente-de-voz) no entra: no guarda sus tokens.

| Modelo | Entrada | Salida |
|---|---|---|
| `gpt-6-luna` (el de por defecto desde el 23/12/2026) | 0,10 | 0,50 |
| `gpt-5.4-mini` | 0,75 | 4,50 |
| `gpt-5.4-nano` | 0,20 | 1,25 |
| `gpt-4o-mini` (se apaga el 14/01/2027) | 0,15 | 0,60 |
| `gpt-4.1-mini` (se apaga el 14/01/2027) | 0,40 | 1,60 |

En USD por millón de tokens. Vale también el nombre con la fecha que guarda
OpenAI («gpt-4o-mini-2024-07-18»), pero no otro modelo que empiece igual
(«gpt-4o-mini-audio-preview»). Si alguna respuesta con tokens es de un modelo
que no está en la tabla (por ejemplo, uno de Anthropic), ese coste sale
`null`, «sin estimación»: mejor nada que un total a medias. Se redondea a 4
decimales. Para un modelo nuevo, basta una línea más en la tabla.

## Endpoints

Todos exigen sesión (`Authorization: Bearer <token>`).

| Método | Ruta | Para qué |
|---|---|---|
| `GET` | `/asistente-bookmy/estado` | ¿Se enseña? `disponible` (plataforma + proveedor) y `activo` (el del usuario). Trae `nombre`, `saludo`, `sugerencias` y `motivo`: `apagado`, `sin_proveedor`, `solo_clientes` o `null`. |
| `PUT` | `/asistente-bookmy/preferencia` | `{ "activo": true }` — el interruptor de la app. |
| `GET` | `/asistente-bookmy/conversacion` | Conversación abierta (últimos 60 mensajes con tarjetas). |
| `POST` | `/asistente-bookmy/conversacion/nueva` | Empezar de cero (botón ↻). |
| `POST` | `/asistente-bookmy/chat` | Mandar un mensaje. |
| `GET` | `/asistente-bookmy/negocio/estado` | Panel del negocio: ¿está disponible? Siempre `200`, con el `motivo` si no (ver [Asistente del negocio (panel)](#asistente-del-negocio-panel)). |
| `GET` | `/asistente-bookmy/negocio/conversacion` | Panel del negocio: conversación abierta (últimos 60 mensajes con tarjetas). |
| `POST` | `/asistente-bookmy/negocio/conversacion/nueva` | Panel del negocio: empezar de cero. |
| `POST` | `/asistente-bookmy/negocio/chat` | Panel del negocio: mandar un mensaje. |
| `GET/PUT` | `/asistente-bookmy/admin/config` | Superadmin: configuración. |
| `GET` | `/asistente-bookmy/admin/resumen?dias=7` | Superadmin: uso, reservas, tokens y coste estimado de la app y del panel, serie diaria. |
| `GET` | `/asistente-bookmy/admin/negocios` | Superadmin: uso por negocio (`dias`, `q`, `pagina`, `limite`). |
| `PUT` | `/asistente-bookmy/admin/negocios/:empresaId` | Superadmin: `{ "activo": false }`, el interruptor de un negocio. |
| `GET` | `/asistente-bookmy/admin/conversaciones` | Superadmin: listado (`pagina`, `limite`, `canal`, `empresaId`, `q`). |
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
tope por usuario. `modoPrueba` es siempre `false`: ya no hay modo prueba, y
se sigue enviando para que la app no cambie.

Errores: `403` asistente apagado (plataforma o usuario) o el rol no es
`CLIENT`, también el superadmin (en el idioma de la cuenta) · `409` aún se está
respondiendo el mensaje anterior de esa conversación (no reenviar solo; el
mensaje va en el idioma del usuario) · `429` más de 12 mensajes por minuto ·
`400` validación. Un turno puede tardar hasta unos 90 s. Una pregunta que no
es de Bookmy **no es un error**: `200`, con el texto fijo en `mensaje.texto` y
sin tarjetas (ver [Solo Bookmy](#solo-bookmy)).

El `429` dice lo que de verdad falta para poder escribir: lo que le queda al
**bloqueo** (`timeToBlockExpire`), no a la ventana del contador. La cabecera
`Retry-After` la pone la librería con ese valor (el guard solo la pone si
falta) y el cuerpo trae los mismos segundos en `retryAfterSeconds` y el aviso
en el idioma de la cuenta: «Vas muy rápido. Espera 61 segundos y vuelve a
escribir.» / «You're going too fast. Wait 61 seconds and write again.». Ni la
app ni el panel reintentan solos: el usuario vuelve a escribir o pulsa
**Reintentar**.

**Un `429` antes de los 12 mensajes (arreglado).** En una prueba, un usuario
recibió el `429` con 10 mensajes en el último minuto. No era el código del
asistente (el tope, el guard y su clave por usuario están bien): es un fallo de
`@nestjs/throttler` 6.5.0 con el almacén en memoria
(`ThrottlerStorageService`). Cada mensaje programa un temporizador que lo
descuenta al minuto, y esos temporizadores se guardan por **nombre** del
límite (`default`), no por clave. Cuando a **cualquier** clave de ese almacén
(otro usuario u otra ruta) se le acaba un bloqueo (`resetBlockdRequest`), la
librería borra los temporizadores de **todas** (`clearExpirationTimes`): los
mensajes que ya contaban a los demás no se descuentan nunca y se suman a los
nuevos, hasta que esa clave se bloquea y se suelta.

En los tres asistentes, cada persona lleva **sus propios relojes**:
`conRelojesPropios` (`src/assistant/guards/relojes-propios.ts`) envuelve el
almacén y le pasa la clave de la persona como nombre del límite. `node_modules`
no se toca. `asistente-bookmy-throttler.guard.spec.ts` lo prueba con el almacén
de verdad: sin el arreglo, el bloqueo de Ana congela la cuenta de Luis; con él,
no. Los demás límites del backend que usan esta librería (login, OTP, SMS,
correo, contacto…) **siguen con el fallo**.

### Tarjetas

| `tipo` | Qué pinta la app | Botones → lo que manda |
|---|---|---|
| `cliente` | Etiqueta «Cliente habitual · 14 visitas» | — |
| `opciones` | Lista de servicio + negocio | Tocar una → `elegir_opcion` |
| `sede` | Ficha del negocio y algunos servicios | — |
| `huecos` | Chips de hora | Tocar uno → `elegir_hueco` |
| `extra` | «Sugerencia según tu historial» (o «Lo has pedido» si lo pidió él) | Sí → `aceptar_extra` · No → `rechazar_extra` |
| `resumen` | Resumen con total y forma de pago | **Confirmar** → `confirmar` · Cambiar → texto |
| `confirmada` | Reserva hecha | — |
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
«no» del filtro de tema, el corte por tiempo, la respuesta a un **Confirmar**
repetido) van en el idioma en que escribe el usuario si se ve claro
(`idiomaClaro`: «When is my next appointment?» es inglés; «ok», «thanks» o
«Confirmar» no dicen nada). Si no, en el del último mensaje que escribió claro
(`idiomaEscrito`, en la memoria del chat) y, si aún no hay ninguno, en el de
la app. El texto de un toque en una tarjeta no cuenta como escrito por él, ni
un mensaje en otro idioma (portugués, francés, ruso…). Con el historial ya
leído (el texto vacío, el «no» del filtro, el corte por tiempo), a falta de
`idiomaEscrito` vale el de la última respuesta clara (ver [Cómo
funciona](#cómo-funciona)). El texto que sustituye una afirmación sin respaldo
y la frase de la cita que sigue reservada van en el idioma del texto del
modelo, que contesta en el del usuario (`idiomaDelTexto`: el de esos dos que
tenga más palabras corrientes; si no se ve, el del mensaje o el de la
conversación): así no se mezclan el español y el inglés en el mismo mensaje.
Solo hay textos fijos en español y en inglés.

`GET /estado` (y la respuesta de `PUT /preferencia`) trae `saludo` y
`sugerencias` en el idioma de la cuenta **solo si siguen siendo los de
fábrica** (los de la migración, también los de su primera versión, y los de
`SUGERENCIAS_POR_DEFECTO`): a una cuenta en inglés le llegan en inglés. Lo que
el panel haya escrito llega tal cual se guardó, sin traducir. Sin cambios en la
base de datos.

## Configuración del panel

`PUT /asistente-bookmy/admin/config` (todo opcional; lo que no viene no se
toca). `null` solo vale en `indicaciones` y `modelo`, para quitar su valor:
en cualquier otro campo da `400`, igual que un valor de otro tipo. Los topes
aceptan un número o un texto con un número («300»), pero no `true` ni
`false`.

| Campo | Límites |
|---|---|
| `activo` | `true` o `false`: el asistente de la app, para todos. |
| `activoNegocios` | `true` o `false`: el del panel, en todos los negocios. El de un negocio concreto va aparte (ver [Uso por negocio](#uso-por-negocio)). |
| `topeUsuarioDia` | De 1 a 1000. Cuenta todos los canales de esa persona. |
| `topeNegocioDia` | De 1 a 10.000. Los del panel de un negocio, sumando a todos sus usuarios. |
| `topeDiario` | De 1 a 1.000.000. Cuenta la app y el panel. |
| `diasRetencion` | De 7 a 3650. El borrado de cada noche nunca usa menos de 7, aunque la fila tenga otro valor. |
| `modelo` | `null` o vacío = el modelo por defecto. Si no, el id del modelo, recortado: empieza por letra o número y sigue con letras, números o `. _ : / -` (sin espacios, 80 caracteres como mucho). |

El modelo que se usa es, por orden:
1. el del panel;
2. si no hay, `ASISTENTE_BOOKMY_MODEL`;
3. si tampoco hay, con OpenAI, **`gpt-6-luna`** (`MODELO_OPENAI_POR_DEFECTO`,
   en `servicios/config.service.ts`), y con Anthropic, `ANTHROPIC_MODEL` o
   `claude-sonnet-5`.

El asistente **no** sigue a `OPENAI_MODEL`, que es la variable del [asistente
de voz](#asistente-de-voz).

`gpt-6-luna` es el modelo elegido el 23/12/2026. OpenAI apaga `gpt-4o-mini` y
`gpt-4.1-mini` el 14/01/2027, y en las pruebas en vivo con los mismos casos
`gpt-6-luna` acertó más y costó menos:

| | Panel: bien a la primera (de 15) | App: bien a la primera (de 12) |
|---|---|---|
| `gpt-6-luna` | 8 | 7 |
| `gpt-4o-mini` | 4 | 4 |
| `gpt-5.4-mini` | 5 | no se probó |

Las cifras son de antes de los arreglos de ese día. Con ellos, `gpt-6-luna`
llegó a 13 de 15 y a 11 de 12.

El proveedor le manda `reasoning_effort: "none"`, porque en Chat Completions
`gpt-6-luna` solo acepta herramientas así. El turno del panel admite 8 vueltas;
el de la app, 6.

`GET /asistente-bookmy/admin/config` trae `proveedor: { nombre, modelo,
claveConfigurada }`. `proveedor.modelo` es el modelo que de verdad se usa
cuando el campo del panel está vacío: `ASISTENTE_BOOKMY_MODEL` si está; si no,
`gpt-6-luna` con OpenAI, o con Anthropic `ANTHROPIC_MODEL` o `claude-sonnet-5`.

## Puesta en marcha

1. Variables de entorno (ver `.env.example`): **una** clave de IA
   (`ANTHROPIC_API_KEY` u `OPENAI_API_KEY`) y, si hay las dos, `LLM_PROVIDER`.
   Opcional: `ASISTENTE_BOOKMY_MODEL`. Ojo: `LLM_PROVIDER` también lo usa el
   asistente de voz; si lo cambias, cambian los dos. `OPENAI_MODEL` es solo
   del [asistente de voz](#asistente-de-voz): si en el servidor pone
   `gpt-4o-mini`, quítala o cámbiala antes del 14/01/2027.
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
      Cada transacción empieza con `SET LOCAL lock_timeout = '5s'`: una
      migración no espera más de 5 segundos a que otra conexión suelte una
      tabla (mientras espera, frena las escrituras en ella, por ejemplo en
      `users`). Si salta ese límite (error `55P03`), esa migración se deshace
      entera, el script para y lo dice: vuelve a lanzarlo en un rato, mejor
      en una hora de poco tráfico.

   El script lleva también `20261211120000_platino_y_centro_documental`
   (Bookmy Platino), que viaja en la misma rama: sin ella, todo lo que lea la
   tabla `empresas` falla, porque el código de esa rama pide la columna
   `platino`.

   Y `20261222120000_asistente_negocio`, la del [asistente del
   negocio](#asistente-del-negocio-panel). Solo añade: `activo_negocios`
   (`true`) y `tope_negocio_dia` (300) en `asistente_bookmy_config`;
   `empresa_id` y `sede_id` en `asistente_conversaciones`; `origen` (`APP`),
   `tipo` (`RESERVA`), `creada_por_id` y `empresa_id` en `asistente_reservas`,
   cuya cita (`appointment_id`) pasa a ser opcional; y la tabla
   `asistente_negocios` (el interruptor de cada negocio). Las filas que ya hay
   quedan como de la app y, al final, reciben la empresa de la sede de su
   cita (`empresa_id`). Sus claves foráneas bloquean un momento `users`,
   `empresas` y `sedes`: por eso el límite de 5 segundos del script. Va
   **antes** de desplegar el backend: el código nuevo
   lee esas columnas, y sin ellas falla también el asistente de la app. En
   producción, solo con el visto bueno del dueño, con la copia de seguridad y
   con los mismos dos pasos (ensayo y `APLICAR=si`). En desarrollo se aplicó
   con `psql`, en una sola transacción.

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

   El del panel de los negocios también nace **encendido**
   (`activo_negocios`), y cada negocio sin fila en `asistente_negocios` lo
   tiene encendido: todo negocio con Pro o Platino lo ve en cuanto se
   despliega. Si aún no se quiere abrir, apágalo después de la migración y
   **antes** de desplegar:
   `UPDATE asistente_bookmy_config SET activo_negocios = false WHERE id = 1;`
   (o desde el panel, ya desplegado).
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

- Topes: 12 mensajes/minuto por usuario, `topeUsuarioDia` (80), `topeNegocioDia`
  (300) para el panel de cada negocio y `topeDiario` (5000) para toda la
  plataforma. Pasado el tope, contesta sin llamar al modelo (en el idioma en
  que escribe o, si no se ve claro, en el último en que escribió claro o en el
  de la app). El `429` que llegaba antes de tiempo ya no pasa en los
  asistentes (ver [`POST /chat`](#post-asistente-bookmychat)).
  El tope por usuario cuenta todos sus canales. El de la plataforma cuenta la
  app y el panel (`APP` y `NEGOCIO`); las conversaciones `PRUEBA` que queden
  no cuentan. Ver [Topes del panel](#topes-del-panel).
- El gasto se ve en el control del superadmin: un **estimado** en USD de la
  app, del panel y de cada negocio (ver [Gasto estimado](#gasto-estimado)).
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
- El superadmin puede leer las conversaciones, también las del panel de los
  negocios: conviene mencionarlo en la política de privacidad de la app y en
  la del panel.
- En el panel, al modelo le llegan los nombres de los clientes y sus
  contactos enmascarados (ver [Privacidad con la IA](#privacidad-con-la-ia)).
- Ni el chat (`/asistente-bookmy`) ni el asistente de voz (`/api/assistant`)
  cuentan como actividad del negocio en el panel (`RUTAS_IGNORADAS`).

## Pruebas

`npm test -- asistente-bookmy` corre los specs de la lógica de huecos, horarios,
extra, formato, la confirmación en dos pasos, el ciclo modelo ↔ herramientas,
quién puede usarlo, un turno a la vez (`409`, una sola cita con dos
**Confirmar**, un **Confirmar** repetido que no reserva otra vez, nada que
confirmar que el usuario no viera si el turno falla), el
tiempo del turno, las herramientas obligadas (`confirmar` con un «sí» a secas,
`sugerir_extra` al pedir añadir algo, `mis_citas` al preguntar por sus citas, y
lo que se les parece y no lo es: un «sí» a otra pregunta o a un texto sin
pregunta, una respuesta que nombra otra hora, otro día, otra sede, otro
profesional, otra cita u otra opción, «¿La dejo así?», cambiar la hora o el
profesional, el servicio que ya va a reservar, un extra para otro día, sede,
profesional o persona, un «no» con coma, cómo se cancela; y un «Sí» de punta
a punta por `chat()`, con OpenAI simulado y la revisión de verdad, después de
preparar una reserva o una cancelación: solo obliga `confirmar` si la
respuesta solo pedía confirmar lo preparado, también si la revisión dejara
pasar el texto tal cual, con los casos de la sexta y la séptima ronda: la
hora de acabar, otro momento sin nombrarlo y un «Sí, y», y los de la
octava: un consejo o un aviso de la cita, la hora del segundo servicio y la
cortesía con y sin un «sí» explícito; el modelo que llama a `confirmar` por
su cuenta tras «ok, gracias», que no reserva ni cancela nada; y, con el
`confirmar` de verdad, «Sí, gracias», «Sí, me va bien», «Sí, quiero
reservarlo» y «Yes, thanks», que reservan justo lo preparado, «Sí,
cancélala» y «Sí, cancelar», que cancelan justo esa cita (también con sus
citas al lado de la cancelación), «ok, gracias», «gracias», «perfecto»,
«vale, gracias», «Sí, pero a las 11» y «Sí, y», que no hacen nada aunque el
modelo llame a `confirmar`, y el texto fijo con su pregunta y su tarjeta,
al que un «Sí» confirma; y los de la novena: «¿Confírmala, por favor?», el
nombre de la persona que es el de otra profesional, la pregunta fija con su
tarjeta cuando el modelo vuelve a pedir el «sí» sin ella, ningún «no-sí»
que reserve tras ella ni tras el texto fijo de la revisión, el «Sí» que
reserva una vez, y «a las 11:00 no hay disponibilidad» sin buscar, que pide
la revisión y se guarda como el texto fijo que ofrece mirarlo, o tal cual
si busca ese día; y los de la décima: un cambio, otra petición, una
pregunta, un «no» o «lo pienso», cuya respuesta se guarda tal cual, sin
tarjeta, y cuyo «Sí» de después no hace nada, y «ok, gracias» → pregunta
fija → «Sí, gracias» y «ok thanks» → «Yes, thanks», que reservan o
cancelan una vez), las afirmaciones sin respaldo (acción y
estado, «he preparado» otra cosa con y sin su tarjeta, «he preparado los
detalles de tu reserva», «¿Lo confirmo?» con datos de una reserva, la propuesta
cambiada, el cambio con un solo paso hecho, huecos en otro día también en
inglés, un día sin buscar, otras horas u otros importes, una cancelación con
sus datos, otra cita que de verdad tiene, lo reservado varios turnos antes, un
botón que no está y su frase quitada, una prueba dada por hecha, extra
inventado con precios en pesos y frases que no ofrecen nada, revisión sin
confirmar, el texto fijo en el idioma de la respuesta, los textos fijos que
no niegan lo hecho antes, lo hecho dicho con un adverbio o con «is
complete», las horas con «a. m.», lo que dicen las frases de después, una
cancelación que da otra por cancelada, un consejo o una corrección en la
frase siguiente, un consejo que nombra la cita, cada servicio de lo hecho,
una cancelación en pasiva, pedir confirmar sin «?», el aviso de un
`confirmar` que no salió, los textos fijos con algo preparado y la memoria
de sus citas leída desde el día en que las miró, lo hecho antes que respalda
solo sus servicios, un aviso de hasta cuándo se puede cancelar, la reserva
o la cancelación dada por hecha con el sujeto lejos de su verbo, una cita
negada sin buscar, «los dos» con algo preparado, con o sin buscar, «no
available slots» sin buscar, «no hay citas el martes salvo que alguien
cancele», el horario con días y «no hay nada el martes» con sus citas, y
el corpus de 1.656 casos), la búsqueda
(ciudad sin tildes, cercanía con más de
40 sedes, orden con la distancia que se ve, servicios sede a sede, un
negocio por su nombre,
nombres de una sola palabra, «Salon Maria Belleza» sin tildes, su carta si no
tiene lo que pide, el día o la hora que no son el servicio, el reintento
palabra a palabra, el sector dicho de otra forma, un tipo de negocio que
también es un nombre y los de ese tipo primero, la valoración que no es el
servicio, el nombre en la ciudad, una empresa con varias sedes, las notas de
lo que no hay), las fechas de `buscar_huecos` («viernes», «mañana», «que
viene», dos números, una fecha pasada, una franja detrás del día, el día que
nombra el mensaje con «por la mañana», también en dos sedes, con un límite
de hora, con trabajo o un evento suyo, solo si el modelo pidió mañana,
también con la fecha ISO, y nunca hacia el día que quiere evitar), el extra
(desde el hueco o la propuesta, que quepa después, lo que pide la persona,
también si la hora ya lleva uno), cancelar una cita
reservada con su extra (`reservadasJunto` y la frase de la que sigue), el
botón a la app (el hueco elegido gana al servicio equivocado del modelo, nada
con fecha pasada, el porqué de lo descartado, un texto que promete un cambio),
la nota de idioma (al final de cada llamada, la de un toque, la de un mensaje
sin idioma claro, la de un mensaje en otro idioma, en portugués, en francés,
italiano, alemán o neerlandés o hecho de nombres de servicios, el idioma
escrito en la memoria), las listas que se juntan en una frase (frases sueltas
con su «y», minúsculas dentro de la frase, nombres que guardan su
mayúscula), el **Confirmar** repetido que no gasta el tope, los textos en
inglés, el `429`, los recordatorios que siguen a la cita (también movida a más
de un día; con el servicio de notificaciones de verdad), las instrucciones y
los límites de la configuración. Todo con dobles en memoria: no tocan la base
de datos.

Del panel y del control, en specs aparte. El asistente del negocio
(`negocio/`): quién entra (las puertas en orden, el alcance del dueño y del
admin de sede, que no se fía de la empresa de la sesión, la empresa
bloqueada o sin sedes), los topes por usuario, por negocio y de la
plataforma (sin los **Confirmar** repetidos), su conversación (solo la
suya y abierta; si no, otra nueva) y sus rutas y roles. El control del
superadmin (`servicios/admin.service.spec.ts`,
`servicios/admin-negocios.service.spec.ts`, `dto/admin-negocios.dto.spec.ts`
y `asistente-bookmy.controller.spec.ts`): el resumen de la app sin el panel,
el bloque `negocio`, `hoy` contado como el tope, la serie con las dos
columnas nuevas, la tabla de precios con los nombres con fecha (y
`null` con un modelo sin precio), las conversaciones por canal y por
negocio con su empresa, el uso por negocio (todas las empresas, el orden en
SQL, el plan con Pro regalado o con Platino caducado, una búsqueda con `%` o
`_`, los límites de `dias`, `limite` y `q`), el interruptor de un negocio
(`404` si no existe) y que solo el superadmin entra en sus rutas. También
con dobles en memoria.

El motor del panel, también en `negocio/`: el turno
(`turno-negocio.service.spec.ts`: el `409`, los topes, el **Confirmar**
repetido, los botones, el «sí» escrito, la revisión, el tiempo y las
vueltas, cómo acabó cada llamada para el filtro, el idioma del turno en las
herramientas, la nota saneada y las referencias quitadas del texto), los
botones de huecos y clientes y la intención de mover
(`turno-negocio.boton.spec.ts`), la pregunta fija con su tarjeta
(`repregunta-negocio.spec.ts`), la nota como datos
(`saneado-negocio.spec.ts`), las reglas del prompt (`prompt-negocio.spec.ts`),
las herramientas y su alcance (`herramientas-negocio.service.spec.ts`: el
email exacto con «%» y «_», los huecos cerca de la hora pedida, los ids que
no valen, la agenda con lo mirado, lo que ve el admin de sede y la cita que
se intentó cancelar o mover), los teléfonos con y sin prefijo
(`telefono-negocio.spec.ts`), las acciones con los servicios del panel y su
deshacer, también a medias (`acciones-negocio.service.spec.ts`), la
reasignación en la franja nueva y sin aviso
(`data/appointment/appointment.service.reasignar.spec.ts`), «Nueva
conversación» con un turno en marcha (`asistente-negocio.service.spec.ts`),
la memoria y la privacidad. El «sí» y las afirmaciones del panel, en
`logica/negocio/` (con su corpus propio, `negocio.corpus.spec.ts`; el de la
app no cambia). Del control: el `400` con `null` en la configuración
(`dto/config-asistente.dto.spec.ts`), la `empresa_id` de las reservas de la
app (`servicios/reservas.service.spec.ts`) y el script de migraciones con su
límite de espera, con un `psql` simulado
(`migracion-asistente-negocio.spec.ts`). Y dos de punta a punta:
`turno-negocio.consentimiento.spec.ts` pasa un turno con la puerta del «sí»,
el filtro de afirmaciones y el ejecutor de verdad («sí, para Ana» reserva;
«sí, pero para Marta», no, aunque el modelo llame a `confirmar`), y
`asistente-bookmy.module.spec.ts` monta el módulo entero con sus módulos de
verdad y Prisma simulado (si un módulo deja de exportar algo que usa el
asistente, falla). Ninguno toca la base de datos ni la IA.

Que solo hable de Bookmy, en `asistente-bookmy.tema.spec.ts` y
`negocio/turno-negocio.tema.spec.ts`: el texto fijo sin ejecutar ninguna
herramienta, la `mezcla` que repite la llamada, lo que no pasa por el filtro,
la propuesta que sigue ahí después del «no» y los tokens que se apuntan. El
filtro y el asistente de voz están en otra carpeta, con su propia orden:
`npm test -- src/assistant` corre el filtro (`tema/filtro-tema.spec.ts`), la
voz (`assistant.service.spec.ts`), su historial (`sanear-historial.spec.ts`),
sus dos cupos (`guards/assistant-throttler.guard.spec.ts`), la petición y los
proveedores. Todos van con un modelo simulado: que la regla y el filtro
**acierten** solo se ve midiendo con el de verdad (ver [Solo
Bookmy](#solo-bookmy)).
