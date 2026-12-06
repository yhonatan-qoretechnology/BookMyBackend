import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
// stripe es CommonJS (`export =`) y el proyecto no usa esModuleInterop:
// con `import Stripe from` el `.default` sería undefined en ejecución.
import Stripe = require('stripe');

/**
 * Pasarela de cobro al cliente (Stripe). Muestra al cliente con qué pagar
 * (tarjeta, Apple Pay, Google Pay), comprueba con su banco si tiene saldo
 * y responde aprobado/rechazado al momento. Wise NO cobra: solo liquida
 * después al negocio lo que Stripe ya cobró.
 *
 * Sin STRIPE_SECRET_KEY, isEnabled() es false y el pago online se rechaza
 * con un mensaje claro en vez de simularse.
 */
@Injectable()
export class StripeService {
  private readonly logger = new Logger(StripeService.name);
  private readonly client: Stripe.Stripe | null;
  private readonly webhookSecret: string | undefined;
  /** Etiqueta del entorno en los clientes de Stripe (ver clienteDe). */
  private readonly entorno: string;

  constructor(config: ConfigService) {
    const key = config.get<string>('STRIPE_SECRET_KEY');
    this.client = key ? Stripe(key) : null;
    this.webhookSecret = config.get<string>('STRIPE_WEBHOOK_SECRET');
    // `||` y no `??`: `STRIPE_CUSTOMER_ENV=` vacío en el .env llega como ''
    // y dejaría la etiqueta en blanco (Stripe borra un metadato vacío).
    this.entorno =
      (
        config.get<string>('STRIPE_CUSTOMER_ENV')?.trim() ||
        config.get<string>('NODE_ENV')?.trim() ||
        'development'
      ).replace(/[^a-zA-Z0-9_-]/g, '') || 'development';
  }

  isEnabled() {
    return this.client !== null;
  }

  private get stripe(): Stripe.Stripe {
    if (!this.client)
      throw new ServiceUnavailableException(
        'Los pagos online no están configurados (falta STRIPE_SECRET_KEY).',
      );
    return this.client;
  }

  /** Cliente de Stripe del usuario: ahí quedan guardadas sus tarjetas.
      Primero el id guardado en Users; si no hay, se busca por metadata
      (usuario + entorno) y si no, se crea. Los clientes antiguos sin la
      etiqueta de entorno y sin id guardado ya no se encuentran: se crea uno
      nuevo (solo afectó al periodo de pruebas en sandbox). */
  private async clienteDe(userId: number, email: string, guardado?: string | null) {
    if (guardado) {
      const cliente = await this.stripe.customers.retrieve(guardado);
      if (!cliente.deleted) return cliente;
    }
    /* La búsqueda incluye el ENTORNO además del id de usuario: si dos bases
       de datos (local y servidor, o dos desarrolladores) comparten la misma
       cuenta de Stripe, el usuario 5 de una no debe heredar el cliente —ni
       las tarjetas guardadas— del usuario 5 de la otra. `userId` sale del
       JWT firmado y es numérico, y `entorno` se limpia en el constructor,
       así que no hay inyección en la consulta. */
    const encontrados = await this.stripe.customers.search({
      query: `metadata['bookmyUserId']:'${Number(userId)}' AND metadata['bookmyEnv']:'${this.entorno}'`,
      limit: 1,
    });
    if (encontrados.data[0]) return encontrados.data[0];
    return this.stripe.customers.create({
      email,
      metadata: { bookmyUserId: String(userId), bookmyEnv: this.entorno },
    });
  }

  /**
   * Prepara el cobro para la hoja de pago de la app. Si el pago ya tiene un
   * PaymentIntent abierto (el cliente cerró la hoja y vuelve a intentarlo),
   * se reutiliza en vez de crear otro cobro.
   */
  async prepararCobro(params: {
    paymentId: number;
    appointmentId: number;
    userId: number;
    email: string;
    monto: number;
    intentExistente?: string | null;
    customerIdGuardado?: string | null;
  }) {
    const cliente = await this.clienteDe(
      params.userId,
      params.email,
      params.customerIdGuardado,
    );

    let intent: Stripe.PaymentIntent | null = null;
    if (params.intentExistente?.startsWith('pi_')) {
      const previo = await this.stripe.paymentIntents.retrieve(
        params.intentExistente,
      );
      if (!['succeeded', 'canceled'].includes(previo.status)) intent = previo;
    }

    if (!intent) {
      intent = await this.stripe.paymentIntents.create(
        {
          amount: Math.round(params.monto * 100),
          currency: 'eur',
          customer: cliente.id,
          // Stripe decide qué métodos mostrar según el dispositivo y lo
          // activado en el panel (tarjeta, Apple Pay, Google Pay...).
          automatic_payment_methods: { enabled: true },
          description: `Reserva Bookmy #${params.appointmentId}`,
          metadata: {
            paymentId: String(params.paymentId),
            appointmentId: String(params.appointmentId),
            bookmyUserId: String(params.userId),
          },
        },
        // Reintentos de la misma petición no crean dos cobros.
        { idempotencyKey: `bookmy-payment-${params.paymentId}` },
      );
    }

    /* La sesión de cliente deja a la hoja de pago mostrar las tarjetas
       guardadas y ofrecer "Guardar para futuras compras". Con la clave
       efímera sola, las tarjetas se guardaban pero la hoja no las volvía a
       mostrar (allow_redisplay quedaba "unspecified"). */
    const sesion = await this.stripe.customerSessions.create({
      customer: cliente.id,
      components: {
        mobile_payment_element: {
          enabled: true,
          features: {
            payment_method_save: 'enabled',
            payment_method_redisplay: 'enabled',
            payment_method_remove: 'enabled',
            payment_method_allow_redisplay_filters: ['always', 'limited', 'unspecified'],
          },
        },
      },
    });
    // La clave efímera queda para las versiones de la app anteriores.
    const clave = await this.stripe.ephemeralKeys.create(
      { customer: cliente.id },
      { apiVersion: '2026-08-26.dahlia' },
    );

    return {
      paymentIntentId: intent.id,
      clientSecret: intent.client_secret,
      customerId: cliente.id,
      customerSessionClientSecret: sesion.client_secret,
      ephemeralKey: clave.secret,
    };
  }

  /** El cobro con su cargo (tarjeta, recibo, resultado del banco). */
  obtenerCobro(paymentIntentId: string) {
    return this.stripe.paymentIntents.retrieve(paymentIntentId, {
      expand: ['latest_charge'],
    });
  }

  /** Lo que conviene tener a mano ante una reclamación, sin ir a Stripe. */
  resumenDelCobro(intent: Stripe.PaymentIntent) {
    const cargo =
      intent.latest_charge && typeof intent.latest_charge === 'object'
        ? intent.latest_charge
        : null;
    const tarjeta = cargo?.payment_method_details?.card;
    return {
      pasarela: 'stripe',
      paymentIntent: intent.id,
      cargo: cargo?.id ?? (intent.latest_charge as string | null) ?? null,
      cliente: typeof intent.customer === 'string' ? intent.customer : intent.customer?.id ?? null,
      importe: intent.amount_received / 100,
      moneda: intent.currency,
      metodo: cargo?.payment_method_details?.type ?? null,
      tarjeta: tarjeta
        ? {
            marca: tarjeta.brand,
            ultimos4: tarjeta.last4,
            caduca: `${tarjeta.exp_month}/${tarjeta.exp_year}`,
            pais: tarjeta.country,
            wallet: tarjeta.wallet?.type ?? null,
          }
        : null,
      recibo: cargo?.receipt_url ?? null,
      resultadoBanco: cargo?.outcome
        ? {
            estado: cargo.outcome.network_status,
            motivo: cargo.outcome.reason,
            riesgo: cargo.outcome.risk_level,
          }
        : null,
      cobradoEn: new Date((cargo?.created ?? intent.created) * 1000).toISOString(),
    };
  }

  /** Anula un cobro que el cliente abandonó. Best-effort. */
  async anularCobro(paymentIntentId: string) {
    try {
      const intent = await this.stripe.paymentIntents.retrieve(paymentIntentId);
      if (!['succeeded', 'canceled'].includes(intent.status))
        await this.stripe.paymentIntents.cancel(paymentIntentId);
    } catch (error) {
      this.logger.warn(
        `No se pudo anular el cobro ${paymentIntentId}: ${(error as Error).message}`,
      );
    }
  }

  /* ── Tarjetas guardadas del cliente (pantalla "Métodos de pago") ──
     Las tarjetas viven en Stripe, no en Bookmy: aquí solo se listan, se
     añaden con un SetupIntent (la app abre la hoja de Stripe en modo
     "guardar"), se borran, se marcan como predeterminadas o se les cambia
     la caducidad y el titular. El número de la tarjeta nunca pasa por el
     backend. */

  /** La tarjeta tiene que ser del cliente de Stripe de este usuario. */
  private async tarjetaDelCliente(customerId: string, paymentMethodId: string) {
    // Solo ids de Stripe con su forma (pm_...); lo demás ni se consulta.
    if (!/^pm_[A-Za-z0-9]{6,}$/.test(paymentMethodId))
      throw new BadRequestException('Identificador de tarjeta no válido.');
    let metodo: Stripe.PaymentMethod;
    try {
      metodo = await this.stripe.paymentMethods.retrieve(paymentMethodId);
    } catch (error) {
      // Una tarjeta inexistente era un 500; ahora es el mismo 400 que una
      // ajena, sin distinguir entre los dos casos.
      if ((error as { type?: string }).type === 'StripeInvalidRequestError')
        throw new BadRequestException('Esa tarjeta no es suya.');
      throw error;
    }
    const duenio =
      typeof metodo.customer === 'string' ? metodo.customer : metodo.customer?.id;
    if (duenio !== customerId)
      throw new BadRequestException('Esa tarjeta no es suya.');
    return metodo;
  }

  /** Errores "de petición" de Stripe en las tarjetas (cliente borrado,
      cambio no permitido...) salían como 500 "Internal server error" en
      inglés. Se devuelven como 400 con un mensaje en castellano. */
  private async enStripe<T>(accion: () => Promise<T>, mensaje: string): Promise<T> {
    try {
      return await accion();
    } catch (error) {
      if ((error as { type?: string }).type === 'StripeInvalidRequestError') {
        this.logger.warn(`${mensaje}: ${(error as Error).message}`);
        throw new BadRequestException(mensaje);
      }
      throw error;
    }
  }

  async listarTarjetas(customerId: string | null | undefined) {
    if (!customerId) return { tarjetas: [], predeterminada: null };
    const [cliente, metodos] = await this.enStripe(
      () =>
        Promise.all([
          this.stripe.customers.retrieve(customerId),
          this.stripe.paymentMethods.list({ customer: customerId, type: 'card', limit: 20 }),
        ]),
      'No se pudieron leer sus tarjetas guardadas.',
    );
    const predeterminada =
      !cliente.deleted && cliente.invoice_settings?.default_payment_method
        ? typeof cliente.invoice_settings.default_payment_method === 'string'
          ? cliente.invoice_settings.default_payment_method
          : cliente.invoice_settings.default_payment_method.id
        : null;
    return {
      predeterminada,
      tarjetas: metodos.data.map((m) => ({
        id: m.id,
        marca: m.card?.brand ?? 'card',
        ultimos4: m.card?.last4 ?? '',
        mesCaducidad: m.card?.exp_month ?? null,
        anioCaducidad: m.card?.exp_year ?? null,
        titular: m.billing_details?.name ?? null,
        wallet: m.card?.wallet?.type ?? null,
        predeterminada: m.id === predeterminada,
        creadaEn: new Date(m.created * 1000).toISOString(),
      })),
    };
  }

  /** Datos para que la app abra la hoja de Stripe en modo "guardar tarjeta". */
  async prepararAltaTarjeta(params: {
    userId: number;
    email: string;
    customerIdGuardado?: string | null;
  }) {
    const cliente = await this.clienteDe(
      params.userId,
      params.email,
      params.customerIdGuardado,
    );
    const setup = await this.stripe.setupIntents.create({
      customer: cliente.id,
      usage: 'off_session',
      // Solo tarjetas (Apple Pay y Google Pay guardan una tarjeta): con los
      // métodos automáticos la hoja podía guardar Link o cuentas bancarias,
      // que no salen en la lista de "Métodos de pago" (filtra type: 'card').
      payment_method_types: ['card'],
      metadata: { bookmyUserId: String(params.userId) },
    });
    const sesion = await this.stripe.customerSessions.create({
      customer: cliente.id,
      components: {
        mobile_payment_element: {
          enabled: true,
          features: {
            payment_method_save: 'enabled',
            payment_method_redisplay: 'enabled',
            payment_method_remove: 'enabled',
            payment_method_allow_redisplay_filters: ['always', 'limited', 'unspecified'],
          },
        },
      },
    });
    return {
      setupIntentClientSecret: setup.client_secret,
      customerId: cliente.id,
      customerSessionClientSecret: sesion.client_secret,
    };
  }

  async eliminarTarjeta(customerId: string, paymentMethodId: string) {
    await this.tarjetaDelCliente(customerId, paymentMethodId);
    await this.enStripe(
      () => this.stripe.paymentMethods.detach(paymentMethodId),
      'No se pudo eliminar la tarjeta.',
    );
    return { eliminada: paymentMethodId };
  }

  async marcarPredeterminada(customerId: string, paymentMethodId: string) {
    await this.tarjetaDelCliente(customerId, paymentMethodId);
    await this.enStripe(
      () =>
        this.stripe.customers.update(customerId, {
          invoice_settings: { default_payment_method: paymentMethodId },
        }),
      'No se pudo marcar la tarjeta como predeterminada.',
    );
    return { predeterminada: paymentMethodId };
  }

  /** Stripe no deja cambiar el número: solo la caducidad y el titular. Para
      otro número se borra la tarjeta y se añade la nueva. */
  async actualizarTarjeta(
    customerId: string,
    paymentMethodId: string,
    datos: { mesCaducidad?: number; anioCaducidad?: number; titular?: string },
  ) {
    await this.tarjetaDelCliente(customerId, paymentMethodId);
    const card =
      datos.mesCaducidad || datos.anioCaducidad
        ? { exp_month: datos.mesCaducidad, exp_year: datos.anioCaducidad }
        : undefined;
    const metodo = await this.enStripe(
      () => this.stripe.paymentMethods.update(paymentMethodId, {
      ...(card ? { card } : {}),
      ...(datos.titular !== undefined
        ? // Cadena vacía = Stripe borra el titular (undefined no lo tocaba).
          { billing_details: { name: datos.titular.trim() } }
        : {}),
      }),
      'No se pudo actualizar la tarjeta.',
    );
    return {
      id: metodo.id,
      mesCaducidad: metodo.card?.exp_month ?? null,
      anioCaducidad: metodo.card?.exp_year ?? null,
      titular: metodo.billing_details?.name ?? null,
    };
  }

  /** Verifica la firma del webhook: sin ella cualquiera podría marcar
      pagos como cobrados llamando a la URL. */
  leerWebhook(rawBody: Buffer | undefined, firma: string | undefined) {
    if (!this.webhookSecret)
      throw new ServiceUnavailableException('Falta STRIPE_WEBHOOK_SECRET.');
    if (!rawBody || !firma)
      throw new BadRequestException('Webhook de Stripe sin cuerpo o sin firma.');
    try {
      return this.stripe.webhooks.constructEvent(
        rawBody,
        firma,
        this.webhookSecret,
      );
    } catch {
      throw new BadRequestException('Firma del webhook de Stripe no válida.');
    }
  }
}
