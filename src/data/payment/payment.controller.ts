import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  type RawBodyRequest,
} from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../../auth/common/decorators/public.decorator';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthUser } from '../../auth/common/decorators/auth-user.decorator';
import { Roles } from '../../auth/common/decorators/roles.decorator';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { ModuloPro, PlanProGuard } from '../empresa/plan-pro.guard';
import { CreatePaymentCardDto } from './dto/create-payment-card.dto';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { CreatePaymentItemDto } from './dto/create-payment-item.dto';
import { CreateCobroOtroDto } from './dto/create-cobro-otro.dto';
import { EnviarDianDto } from './dto/enviar-dian.dto';
import { PaymentCardResponseDto } from './dto/payment-card-response.dto';
import { UpdatePaymentCardDto } from './dto/update-payment-card.dto';
import { UpdateStripeCardDto } from './dto/update-stripe-card.dto';
import { PaymentService } from './payment.service';

@ApiTags('Payments')
@Controller('payments')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  /* ── Pantallas de Facturación del panel: son de Bookmy CRM Pro ──
     El guard va ruta a ruta, NO en el controlador: crear un pago, las
     tarjetas y confirmar/cancelar los usa también la app del cliente,
     que no pertenece a ninguna empresa y exigirPro la rechazaría. */

  @Get(':id/items')
  @ModuloPro('La facturación')
  @UseGuards(PlanProGuard)
  @ApiOperation({ summary: 'Adicionales de una factura' })
  @ApiOkResponse({ description: 'Lista de conceptos adicionales.' })
  async listItems(
    @Param('id') id: string,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.listPaymentItems(Number(id), user);
  }

  @Post(':id/items')
  @ModuloPro('La facturación')
  @UseGuards(PlanProGuard)
  @ApiOperation({
    summary: 'Anadir un adicional a la factura',
    description:
      'Suma el concepto al total de la factura. El total se recalcula en el servidor: base del servicio + adicionales.',
  })
  @ApiCreatedResponse({ description: 'Factura con el total actualizado.' })
  async addItem(
    @Param('id') id: string,
    @Body() dto: CreatePaymentItemDto,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.addPaymentItem(Number(id), dto, user);
  }

  @Delete('items/:itemId')
  @ModuloPro('La facturación')
  @UseGuards(PlanProGuard)
  @ApiOperation({ summary: 'Quitar un adicional de la factura' })
  @ApiOkResponse({ description: 'Factura con el total actualizado.' })
  async removeItem(
    @Param('itemId') itemId: string,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.removePaymentItem(Number(itemId), user);
  }

  @Post()
  @ApiOperation({ summary: 'Crear un pago (total o parcial)' })
  async createPayment(
    @Body() dto: CreatePaymentDto,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.createPayment(dto, user);
  }

  /* ── Pago online con Stripe (la pasarela que cobra al cliente) ── */

  @Post('stripe/webhook')
  @Public()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Webhook de Stripe',
    description:
      'Stripe avisa aquí de cobros, fallos, reembolsos y disputas. Pública, pero con la firma verificada (STRIPE_WEBHOOK_SECRET).',
  })
  stripeWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') firma?: string,
  ) {
    return this.paymentService.procesarWebhookStripe(req.rawBody, firma);
  }

  /* Tarjetas guardadas del usuario de la sesión. Siempre las suyas: el
     cliente de Stripe sale del usuario autenticado, nunca de la petición. */

  @Get('stripe/tarjetas')
  @ApiOperation({ summary: 'Mis tarjetas guardadas en Stripe' })
  listarTarjetasStripe(@AuthUser() user: AuthenticatedUser) {
    return this.paymentService.listarTarjetasStripe(user);
  }

  @Post('stripe/tarjetas/alta')
  @ApiOperation({
    summary: 'Preparar el alta de una tarjeta',
    description:
      'Devuelve setupIntentClientSecret, customerId y customerSessionClientSecret para abrir la hoja de Stripe en modo "guardar tarjeta". El número nunca pasa por Bookmy.',
  })
  prepararAltaTarjetaStripe(@AuthUser() user: AuthenticatedUser) {
    return this.paymentService.prepararAltaTarjetaStripe(user);
  }

  @Patch('stripe/tarjetas/:paymentMethodId/predeterminada')
  @ApiOperation({ summary: 'Marcar una tarjeta como predeterminada' })
  predeterminarTarjetaStripe(
    @Param('paymentMethodId') paymentMethodId: string,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.predeterminarTarjetaStripe(user, paymentMethodId);
  }

  @Patch('stripe/tarjetas/:paymentMethodId')
  @ApiOperation({
    summary: 'Actualizar caducidad o titular de una tarjeta',
    description: 'Stripe no deja cambiar el número: para eso se borra y se añade otra.',
  })
  actualizarTarjetaStripe(
    @Param('paymentMethodId') paymentMethodId: string,
    @Body() datos: UpdateStripeCardDto,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.actualizarTarjetaStripe(user, paymentMethodId, datos);
  }

  @Delete('stripe/tarjetas/:paymentMethodId')
  @ApiOperation({ summary: 'Eliminar una tarjeta guardada' })
  eliminarTarjetaStripe(
    @Param('paymentMethodId') paymentMethodId: string,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.eliminarTarjetaStripe(user, paymentMethodId);
  }

  @Post('stripe/:id/preparar')
  @ApiOperation({
    summary: 'Preparar la hoja de pago de Stripe para un pago online',
    description:
      'Devuelve clientSecret, customerId y customerSessionClientSecret (tarjetas guardadas) para la hoja de pago de la app. ephemeralKey queda para versiones antiguas.',
  })
  prepararStripe(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.prepararCobroStripe(id, user);
  }

  @Post('stripe/:id/confirmar')
  @ApiOperation({
    summary: 'Confirmar un pago online tras la hoja de pago',
    description: 'Consulta a Stripe; si el cobro está hecho, marca PAID y liquida al negocio por Wise.',
  })
  confirmarStripe(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.confirmarCobroStripe(id, user);
  }

  @Post('stripe/:id/cancelar')
  @ApiOperation({ summary: 'El cliente abandonó el pago online: anula el cobro y la cita' })
  cancelarStripe(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.cancelarCobroStripe(id, user);
  }

  @Get(':id/eventos')
  @ApiOperation({
    summary: 'Historial de un pago',
    description:
      'Cada paso del pago (preparado, cobrado, fallido, reembolso, disputa, liquidación Wise...) con la respuesta completa de Stripe o Wise. Para reclamaciones. Solo Bookmy y el negocio del pago.',
  })
  eventos(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.eventosDelPago(id, user);
  }

  @Post('otro')
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
  @ModuloPro('La facturación')
  @UseGuards(PlanProGuard)
  @ApiOperation({
    summary: 'Cobro de «Otro servicio»',
    description:
      'Concepto y precio escritos a mano (lo que no está en el catálogo). Crea la cita ya hecha y el ticket pagado.',
  })
  async cobroOtro(
    @Body() dto: CreateCobroOtroDto,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.cobroOtro(dto, user);
  }

  @Patch(':id/facturar')
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
  @ModuloPro('La facturación')
  @UseGuards(PlanProGuard)
  @ApiOperation({
    summary: 'Pasar un ticket a factura',
    description:
      'Le asigna el siguiente número de factura del negocio. Las facturas son las que van a la DIAN; los tickets no.',
  })
  async facturar(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.facturar(id, user);
  }

  @Post('dian/enviar')
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
  @ModuloPro('La facturación')
  @UseGuards(PlanProGuard)
  @ApiOperation({
    summary: 'Enviar facturas a la DIAN',
    description:
      'Manda una o varias facturas juntas y las agrupa (FE-AAAAMMDD-NNN). Devuelve los grupos creados.',
  })
  async enviarDian(
    @Body() dto: EnviarDianDto,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.enviarDian(dto.paymentIds, user);
  }

  @Get('dian/envios')
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
  @ModuloPro('La facturación')
  @UseGuards(PlanProGuard)
  @ApiOperation({ summary: 'Grupos de facturas enviados a la DIAN, con sus facturas' })
  @ApiQuery({ name: 'empresaId', required: false })
  @ApiQuery({ name: 'sedeId', required: false })
  async enviosDian(
    @AuthUser() user: AuthenticatedUser,
    @Query('empresaId') empresaId?: string,
    @Query('sedeId') sedeId?: string,
  ) {
    return this.paymentService.enviosDian(user, {
      empresaId: empresaId ? Number(empresaId) : undefined,
      sedeId: sedeId ? Number(sedeId) : undefined,
    });
  }

  @Patch(':id/marcar-pagado')
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
  @ModuloPro('La facturación')
  @UseGuards(PlanProGuard)
  @ApiOperation({
    summary: 'Marcar un ticket o factura como pagado',
    description: 'Pasa de Pendiente (o reservado) a Pagado y lo anota en el historial del pago.',
  })
  async marcarPagado(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.marcarPagado(id, user);
  }

  @Patch(':id/confirm')
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
  @ApiOperation({ summary: 'Confirmar pago restante en establecimiento' })
  async confirmRemaining(
    @Param('id') id: string,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.confirmRemainingPayment(Number(id), user);
  }

  @Patch(':id/cancel')
  @ApiOperation({ summary: 'Cancelar un pago' })
  async cancelPayment(
    @Param('id') id: string,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.cancelPayment(Number(id), user);
  }

  @Patch(':id/confirm-wise-transfer')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Confirmar que la transferencia bancaria por Wise llegó a Bookmy',
    description:
      'Solo Bookmy puede ver su propia cuenta Wise, así que esto se confirma a mano. Marca el pago PAID y liquida al negocio.',
  })
  async confirmWiseTransfer(
    @Param('id') id: string,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.confirmWiseTransfer(Number(id), user);
  }

  @Get('wise/pendientes')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Transferencias Wise pendientes de confirmar',
    description:
      'Pagos de clientes por transferencia a la cuenta Wise de Bookmy que aún no se han confirmado. Se cotejan con la referencia BOOKMY-<id> en Wise.',
  })
  async wisePendientes() {
    return this.paymentService.transferenciasWisePendientes();
  }

  @Get()
  @ModuloPro('La facturación')
  @UseGuards(PlanProGuard)
  @ApiOperation({ summary: 'Listar todos los pagos' })
  @ApiQuery({
    name: 'userId',
    required: false,
    description: 'Filtra los pagos pertenecientes a un usuario específico',
  })
  async list(
    @AuthUser() user: AuthenticatedUser,
    @Query('userId') userId?: string,
  ) {
    return this.paymentService.listPayments(
      user,
      userId ? Number(userId) : undefined,
    );
  }

  @Get('filter')
  @ModuloPro('La facturación')
  @UseGuards(PlanProGuard)
  @ApiOperation({ summary: 'Filtrar pagos por usuario y/o sede' })
  @ApiQuery({
    name: 'userId',
    required: false,
    description: 'Filtra los pagos pertenecientes a un usuario específico',
  })
  @ApiQuery({
    name: 'sedeId',
    required: false,
    description: 'Filtra los pagos pertenecientes a una sede específica',
  })
  async filter(
    @AuthUser() user: AuthenticatedUser,
    @Query('userId') userId?: string,
    @Query('sedeId') sedeId?: string,
  ) {
    return this.paymentService.filterPayments(user, {
      userId: userId ? Number(userId) : undefined,
      sedeId: sedeId ? Number(sedeId) : undefined,
    });
  }

  /* ── Tarjetas guardadas ──
     El guard global ya exige sesión, pero el userId venía del body/URL:
     cualquiera con sesión podía ver o tocar las tarjetas de otro. Ahora
     cada uno solo opera sobre las suyas (SUPER_ADMIN, sobre cualquiera). */
  private titularDeTarjetas(user: AuthenticatedUser, userId?: number) {
    if (user.role === Role.SUPER_ADMIN && userId) return userId;
    if (userId && userId !== user.userId)
      throw new ForbiddenException('Solo puede gestionar sus propias tarjetas.');
    return user.userId;
  }

  @Post('cards')
  @ApiOperation({ summary: 'Registrar una tarjeta para el usuario de la sesión' })
  @ApiCreatedResponse({ type: PaymentCardResponseDto })
  async createCard(
    @Body() dto: CreatePaymentCardDto,
    @AuthUser() user: AuthenticatedUser,
  ) {
    const userId = this.titularDeTarjetas(user, dto.userId);
    return this.paymentService.createPaymentCard({ ...dto, userId });
  }

  @Get('cards/:userId')
  @ApiOperation({ summary: 'Listar tarjetas guardadas de un usuario' })
  @ApiOkResponse({ type: PaymentCardResponseDto, isArray: true })
  async listCards(
    @Param('userId') userId: string,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.listPaymentCards(
      this.titularDeTarjetas(user, Number(userId)),
    );
  }

  @Patch('cards/:id')
  @ApiOperation({ summary: 'Actualizar datos de una tarjeta guardada' })
  @ApiOkResponse({ type: PaymentCardResponseDto })
  async updateCard(
    @Param('id') id: string,
    @Body() dto: UpdatePaymentCardDto,
    @AuthUser() user: AuthenticatedUser,
  ) {
    const userId = this.titularDeTarjetas(user, dto.userId);
    return this.paymentService.updatePaymentCard(Number(id), { ...dto, userId });
  }

  @Delete('cards/:id')
  @ApiOperation({ summary: 'Eliminar (desactivar) una tarjeta guardada' })
  @ApiOkResponse({ type: PaymentCardResponseDto })
  async removeCard(
    @Param('id') id: string,
    @AuthUser() user: AuthenticatedUser,
    @Query('userId') userId?: string,
  ) {
    return this.paymentService.removePaymentCard(
      Number(id),
      this.titularDeTarjetas(user, userId ? Number(userId) : undefined),
    );
  }
}
