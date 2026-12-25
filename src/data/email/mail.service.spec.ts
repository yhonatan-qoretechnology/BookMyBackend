import { ConfigService } from '@nestjs/config';
import type { Transporter } from 'nodemailer';
import { MailService } from './mail.service';

function montar() {
  const transporter = { sendMail: jest.fn().mockResolvedValue({}) };
  const servicio = new MailService(
    transporter as unknown as Transporter,
    {} as ConfigService,
  );
  const html = () =>
    ((transporter.sendMail.mock.calls as unknown[][])[0][0] as { html: string })
      .html;
  return { servicio, transporter, html };
}

describe('MailService.sendGenerico', () => {
  it('sin pie ni idioma, sale el correo de siempre', async () => {
    const { servicio, html } = montar();
    await servicio.sendGenerico({
      to: 'lucia@ejemplo.es',
      asunto: 'Hola',
      mensaje: 'Uno.\n\nDos.',
    });
    expect(html()).toContain('<html lang="es">');
    expect(html()).toContain(
      'Recibes este correo porque tu negocio usa Bookmy.',
    );
  });

  it('con pie e idioma, usa los suyos', async () => {
    const { servicio, html } = montar();
    await servicio.sendGenerico({
      to: 'lucia@ejemplo.es',
      asunto: 'Appointment reminder',
      mensaje: 'Manicure at Estudio Aura.',
      pie: 'You are receiving this email because you booked this appointment with the Bookmy Assistant.',
      idioma: 'en',
    });
    expect(html()).toContain('<html lang="en">');
    expect(html()).toContain(
      'You are receiving this email because you booked this appointment with the Bookmy Assistant.',
    );
    expect(html()).not.toContain('tu negocio usa Bookmy');
  });
});
