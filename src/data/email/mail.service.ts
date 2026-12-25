import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFile } from 'fs/promises';
import Handlebars from 'handlebars';
import type { Transporter } from 'nodemailer';
import { join } from 'path';

// Puppeteer 25 is ESM-only, while this Nest app is compiled to CommonJS.
// Keep the native import() out of TypeScript's CommonJS transform.
const loadPuppeteer = new Function(
  'return import("puppeteer")',
) as () => Promise<typeof import('puppeteer')>;

import { SendInvoiceDto } from './dto/send-invoice.dto';
import { SendInvoicePdfDto } from './dto/send-invoice-pdf.dto';
import { MAIL_TRANSPORTER } from './mail.constants';

@Injectable()
export class MailService {
  constructor(
    @Inject(MAIL_TRANSPORTER)
    private readonly transporter: Transporter,

    private readonly configService: ConfigService,
  ) {}

  async sendUserConfirmation(email: string, otp: string) {
    const url = `${
      this.configService.get<string>('APP_URL') ?? 'http://localhost:3000'
    }/confirm?token=${otp}`;

    const templatePathFromSrc = join(
      process.cwd(),
      'src',
      'data',
      'email',
      'templates',
      'welcome.hbs',
    );

    let templateSource: string;

    try {
      templateSource = await readFile(templatePathFromSrc, 'utf-8');
    } catch {
      const templatePathFromDist = join(__dirname, 'templates', 'welcome.hbs');

      templateSource = await readFile(templatePathFromDist, 'utf-8');
    }

    const template = Handlebars.compile(templateSource);

    await this.transporter.sendMail({
      to: email,

      subject: '¡Bienvenido! Confirma tu correo',

      html: template({
        email,
        otp,
        url,
      }),
    });
  }

  /**
   * Enlace de alta para un empleado recien creado.
   *
   * Se manda al correo PERSONAL, no al de login: el de login lo genera el
   * backend con el patron nombre@empresa.com y es un identificador sintetico,
   * no un buzon al que se pueda escribir.
   *
   * El enlace apunta al PANEL (APP_URL), no al backend, porque quien pinta el
   * formulario de "elige tu contrasena" es el panel.
   */
  async sendEmployeeSetupLink(params: {
    to: string;
    nombre: string;
    empresa: string;
    loginEmail: string;
    token: string;
    expiresAt: Date;
  }) {
    const base =
      this.configService.get<string>('APP_URL') ?? 'http://localhost:3000';
    const url = `${base.replace(/\/$/, '')}/fijar-password?token=${encodeURIComponent(params.token)}`;

    const templatePathFromSrc = join(
      process.cwd(),
      'src',
      'data',
      'email',
      'templates',
      'employee-setup.hbs',
    );

    let templateSource: string;
    try {
      templateSource = await readFile(templatePathFromSrc, 'utf-8');
    } catch {
      const templatePathFromDist = join(
        __dirname,
        'templates',
        'employee-setup.hbs',
      );
      templateSource = await readFile(templatePathFromDist, 'utf-8');
    }

    const template = Handlebars.compile(templateSource);

    await this.transporter.sendMail({
      to: params.to,
      subject: `Activa tu acceso a ${params.empresa}`,
      html: template({
        nombre: params.nombre,
        empresa: params.empresa,
        loginEmail: params.loginEmail,
        url,
        caduca: params.expiresAt.toLocaleDateString('es-ES', {
          day: '2-digit',
          month: 'long',
          year: 'numeric',
        }),
      }),
    });

    return { url };
  }

  async sendPasswordResetOtp(email: string, otp: string) {
    const templatePathFromSrc = join(
      process.cwd(),
      'src',
      'data',
      'email',
      'templates',
      'reset-password.hbs',
    );

    let templateSource: string;

    try {
      templateSource = await readFile(templatePathFromSrc, 'utf-8');
    } catch {
      const templatePathFromDist = join(
        __dirname,
        'templates',
        'reset-password.hbs',
      );

      templateSource = await readFile(templatePathFromDist, 'utf-8');
    }

    const template = Handlebars.compile(templateSource);

    await this.transporter.sendMail({
      to: email,

      subject: 'Código para restablecer tu contraseña',

      html: template({
        email,
        otp,
      }),
    });
  }

  /** Mismo patrón de carga (src en desarrollo, dist en producción) que
      usa cada método de arriba, factorizado para no repetirlo una vez
      más en los dos de abajo. */
  private async loadTemplate(fileName: string): Promise<string> {
    const templatePathFromSrc = join(
      process.cwd(),
      'src',
      'data',
      'email',
      'templates',
      fileName,
    );
    try {
      return await readFile(templatePathFromSrc, 'utf-8');
    } catch {
      const templatePathFromDist = join(__dirname, 'templates', fileName);
      return readFile(templatePathFromDist, 'utf-8');
    }
  }

  /**
   * Formularios públicos de bookmy.es (contacto y solicitud de plan),
   * ya verificados con reCAPTCHA. Llega al buzón de CONTACT_EMAIL con
   * reply-to al remitente para contestarle directamente.
   */
  async sendContacto(datos: {
    origen: 'contacto' | 'solicitud';
    nombre: string;
    correo: string;
    telefono?: string;
    motivo?: string;
    mensaje?: string;
    plan?: string;
    pais?: string;
    tipoEmpresa?: string;
  }) {
    const destino = this.configService.get<string>('CONTACT_EMAIL') || 'contacto@bookmy.es';
    const esSolicitud = datos.origen === 'solicitud';
    const filas = [
      { etiqueta: 'Correo', valor: datos.correo },
      { etiqueta: 'Teléfono', valor: datos.telefono },
      { etiqueta: 'Motivo', valor: datos.motivo },
      { etiqueta: 'Plan', valor: datos.plan },
      { etiqueta: 'País', valor: datos.pais },
      { etiqueta: 'Tipo de empresa', valor: datos.tipoEmpresa },
    ].filter((f) => f.valor);

    const template = Handlebars.compile(await this.loadTemplate('contacto.hbs'));
    await this.transporter.sendMail({
      to: destino,
      replyTo: datos.correo,
      subject: esSolicitud ? 'Nueva solicitud Bookmy' : 'Nuevo mensaje de contacto Bookmy',
      html: template({
        titulo: esSolicitud ? 'Solicitud de plan' : 'Mensaje de contacto',
        nombre: datos.nombre,
        correo: datos.correo,
        filas,
        mensaje: datos.mensaje,
      }),
    });
  }

  /**
   * Correo genérico con la marca de Bookmy: automatizaciones, campañas y
   * avisos de buen uso. `mensaje` es texto plano (los saltos de línea se
   * respetan); Handlebars lo escapa, así que no admite HTML.
   */
  async sendGenerico(params: {
    to: string;
    asunto: string;
    titulo?: string;
    mensaje: string;
    /** Cuerpo ya convertido a HTML seguro (campañas); si llega, sustituye a los párrafos de `mensaje`. */
    html?: string;
    boton?: { texto: string; url: string };
    /** Con `cid`, la imagen va dentro del correo (<img src="cid:…">) en vez de como adjunto suelto. */
    adjuntos?: { filename: string; content: Buffer; contentType: string; cid?: string }[];
    /** Pie del correo. Sin él: «Recibes este correo porque tu negocio usa Bookmy.» */
    pie?: string;
    /** Idioma del correo (atributo lang). Sin él: 'es'. */
    idioma?: 'es' | 'en';
  }) {
    const template = Handlebars.compile(await this.loadTemplate('generico.hbs'));
    await this.transporter.sendMail({
      to: params.to,
      subject: params.asunto,
      html: template({
        titulo: params.titulo ?? params.asunto,
        parrafos: params.mensaje.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean),
        cuerpoHtml: params.html,
        boton: params.boton,
        pie: params.pie,
        idioma: params.idioma,
      }),
      ...(params.adjuntos?.length && { attachments: params.adjuntos }),
    });
  }

  /** Aviso de pago de Bookmy CRM Pro vencido — EmpresaPlanPagoCron. */
  async sendPlanPagoVencido(params: {
    to: string;
    empresaNombre: string;
    monto: string;
    vence: string;
  }) {
    const template = Handlebars.compile(
      await this.loadTemplate('plan-pago-vencido.hbs'),
    );
    await this.transporter.sendMail({
      to: params.to,
      subject: 'Pago de Bookmy CRM Pro vencido',
      html: template(params),
    });
  }

  /** Aviso de prueba de Bookmy CRM Pro por vencer — EmpresaPlanPagoCron. */
  async sendTrialPorVencer(params: {
    to: string;
    empresaNombre: string;
    diasRestantes: number;
  }) {
    const template = Handlebars.compile(
      await this.loadTemplate('trial-por-vencer.hbs'),
    );
    await this.transporter.sendMail({
      to: params.to,
      subject: 'Tu prueba de Bookmy CRM Pro está por terminar',
      html: template(params),
    });
  }

  // 🔥 GENERAR PDF
  async generateInvoicePdf(data: any): Promise<Buffer> {
    const templatePathFromSrc = join(
      process.cwd(),
      'src',
      'data',
      'email',
      'templates',
      'invoice.hbs',
    );

    let templateSource: string;

    try {
      templateSource = await readFile(templatePathFromSrc, 'utf-8');
    } catch {
      const templatePathFromDist = join(
        __dirname,
        'pdf',
        'templates',
        'invoice.hbs',
      );

      templateSource = await readFile(templatePathFromDist, 'utf-8');
    }

    const template = Handlebars.compile(templateSource);

    const finalHtml = template(data);

    const puppeteer = await loadPuppeteer();
    /* En contenedor (root, sin /dev/shm grande) Chrome no arranca sin esto */
    const browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });

    const page = await browser.newPage();

    await page.setContent(finalHtml, {
      waitUntil: 'load',
    });

    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: {
        top: '0',
        right: '0',
        bottom: '0',
        left: '0',
      },
      preferCSSPageSize: true,
    });

    await browser.close();

    return Buffer.from(pdf);
  }

  /** Envía el PDF que ya generó el panel (sin Puppeteer). */
  async sendInvoicePdfEmail(data: SendInvoicePdfDto, pdf: Buffer) {
    const esc = (v: string) =>
      v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
    const negocio = data.negocio?.trim() || 'BookMy';
    const numero = data.numero?.trim();
    const saludo = data.clientName?.trim() ? `Hola ${esc(data.clientName.trim())},` : 'Hola,';
    await this.transporter.sendMail({
      to: data.email,
      subject: `Factura${numero ? ` ${numero}` : ''} · ${negocio}`,
      html: `
        <p>${saludo}</p>
        <p>Gracias por tu visita a <strong>${esc(negocio)}</strong>. Adjuntamos tu factura en PDF.</p>
      `,
      attachments: [
        {
          filename: `factura${numero ? `-${numero.replace(/[^\w-]/g, '')}` : ''}.pdf`,
          content: pdf,
          contentType: 'application/pdf',
        },
      ],
    });
  }

  // 🔥 ENVIAR FACTURA PDF
  async sendInvoiceEmail(data: SendInvoiceDto) {
    const pdf = await this.generateInvoicePdf({
      clientName: data.clientName,

      sede: data.sede,

      invoiceNumber: `INV-${Date.now()}`,

      date: new Date().toLocaleDateString(),

      services: data.services,

      subtotal: data.subtotal,

      total: data.total,
    });

    await this.transporter.sendMail({
      to: data.email,

      subject: 'Factura BookMy',

      html: `
        <h2>Gracias por tu compra</h2>
        <p>Adjuntamos tu factura en PDF.</p>
      `,

      attachments: [
        {
          filename: 'factura.pdf',
          content: pdf,
        },
      ],
    });
  }
}
