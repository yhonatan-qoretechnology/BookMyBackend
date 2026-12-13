import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { EmailController } from './email.controller';
import { MAIL_TRANSPORTER } from './mail.constants';
import { MailService } from './mail.service';

@Module({
  imports: [ConfigModule],
  controllers: [EmailController],
  providers: [
    MailService,
    {
      provide: MAIL_TRANSPORTER,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        /*
         * Remitente de TODOS los correos (facturas, campañas, automatizaciones…),
         * p. ej. «Bookmy <info@bookmy.es>». Sin él, sale la cuenta de EMAIL_USER.
         * Ojo: el servidor SMTP tiene que permitir enviar como esa dirección.
         */
        const from = configService.get<string>('EMAIL_FROM')?.trim();
        return nodemailer.createTransport(
          {
            host: configService.get<string>('EMAIL_HOST'),
            port: Number(configService.get<string>('EMAIL_PORT')),
            secure: configService.get<string>('EMAIL_SECURE') === 'true',
            auth: {
              user: configService.get<string>('EMAIL_USER'),
              pass: configService.get<string>('EMAIL_PASS'),
            },
          },
          from ? { from } : undefined,
        );
      },
    },
  ],
  exports: [MailService],
})
export class MailModule {}
