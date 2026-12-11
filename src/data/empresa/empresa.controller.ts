import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { EstadoPagoPlan, PlanEmpresa, Role } from '@prisma/client';
import { AuthUser } from '../../auth/common/decorators/auth-user.decorator';
import { Public } from '../../auth/common/decorators/public.decorator';
import { Roles } from '../../auth/common/decorators/roles.decorator';
import { EmpresaAccessGuard } from '../../auth/guards/empresa-access.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { CreateEmpresaWithFileDto } from '../empresa/dto/create-empresa-with-file.dto';
import { CreateEmpresaDto } from './dto/create-empresa.dto';
import { CambiarPlatinoDto } from './dto/cambiar-platino.dto';
import { CrearEmpresaPlanPagoDto, MarcarPagoProDto } from './dto/crear-empresa-plan-pago.dto';
import { GuardarCuentaPagoDto } from './dto/guardar-cuenta-pago.dto';
import { EnviarKycDto } from './dto/enviar-kyc.dto';
import { ArchivosKyc, KycService } from './kyc.service';
import { EmpresaCuentaPagoService } from './empresa-cuenta-pago.service';
import { UsoProService } from './uso-pro.service';
import { EmpresaPlanPagoService } from './empresa-plan-pago.service';
import { RegistroNegocioDto } from './dto/registro-negocio.dto';
import { UpdateEmpresaDto } from './dto/update-empresa.dto';
import { EmpresaService } from './empresa.service';
import { Recaptcha } from '../../common/recaptcha/recaptcha.guard';
import { PlanService } from './plan.service';
import { RegistroNegocioService } from './registro-negocio.service';

@ApiTags('Empresas')
@Controller('empresas')
export class EmpresaController {
  constructor(
    private readonly empresaService: EmpresaService,
    private readonly planService: PlanService,
    private readonly registroNegocio: RegistroNegocioService,
    private readonly kyc: KycService,
    private readonly empresaPlanPago: EmpresaPlanPagoService,
    private readonly cuentaPago: EmpresaCuentaPagoService,
    private readonly usoProService: UsoProService,
  ) {}

  /* ── Alta de un negocio desde la web ──────────────────────
     Pública a propósito: es el formulario de "crear cuenta" de
     bookmy.es. Limitada por IP para que no sirva de fábrica de
     empresas falsas. */
  @Post('registro')
  @Public()
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  /* Obligatorio: este alta solo existe en la web (crear cuenta). */
  @Recaptcha({ accion: 'registro_negocio' })
  @ApiOperation({
    summary: 'Registrar un negocio nuevo (empresa + primera sede + administrador)',
    description:
      'Crea la cuenta y devuelve la sesión iniciada. Con plan "pro" arranca con 30 días de prueba de Bookmy CRM Pro.',
  })
  @ApiResponse({ status: 201, description: 'Negocio creado; devuelve { user, token }.' })
  @ApiBadRequestResponse({ description: 'Datos inválidos o correo/teléfono/nombre ya en uso.' })
  async registro(@Body() dto: RegistroNegocioDto) {
    return this.registroNegocio.registrar(dto);
  }

  /* ── Plan y prueba ───────────────────────────────────── */
  @Get(':id/plan')
  @ApiOperation({ summary: 'Plan de la empresa y estado de su prueba' })
  async plan(@Param('id', ParseIntPipe) id: number) {
    return this.planService.estadoDe(id);
  }

  @Post(':id/prueba')
  @UseGuards(RolesGuard, EmpresaAccessGuard)
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN)
  @ApiOperation({
    summary: 'Activar los 30 días de prueba de Bookmy CRM Pro',
    description: 'Solo se puede una vez por empresa.',
  })
  async activarPrueba(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.planService.activarPrueba(id, user);
  }

  @Patch(':id/plan')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Cambiar el plan contratado de una empresa (solo SUPER_ADMIN)',
    description: 'Se usa cuando el negocio paga Bookmy CRM Pro o lo deja.',
  })
  async cambiarPlan(
    @Param('id', ParseIntPipe) id: number,
    @Body('plan') plan: PlanEmpresa,
  ) {
    return this.planService.cambiarPlan(id, plan);
  }

  @Patch(':id/platino')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Activar o quitar Bookmy Platino a una empresa (solo SUPER_ADMIN)',
    description:
      'Platino incluye todo Pro y el módulo de Contabilidad. `hasta` (ISO) es opcional: sin fecha vale hasta que se apague.',
  })
  async cambiarPlatino(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CambiarPlatinoDto,
  ) {
    return this.planService.cambiarPlatino(id, dto.activo, dto.hasta);
  }

  /* ── Verificación de identidad del negocio (KYC) ──────────
     Revisión manual del SUPER_ADMIN. No bloquea nada: la empresa sigue
     trabajando mientras espera. Ojo con el orden de las rutas: esta va
     ANTES de @Get(':id') o "kyc" se tomaría por un id. */
  @Get('kyc/pendientes')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Cola de verificaciones por revisar (solo SUPER_ADMIN)',
    description: 'Las que están EN_REVISION, de la más antigua a la más nueva.',
  })
  async kycPendientes() {
    return this.kyc.pendientes();
  }

  @Get(':id/kyc')
  @ApiOperation({
    summary: 'Estado de la verificación de una empresa',
    description:
      'Accesible para el dueño de esa empresa y para el SUPER_ADMIN. Si nunca ' +
      'envió documentación, devuelve estado PENDIENTE.',
  })
  async kycEstado(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user?: AuthenticatedUser,
  ) {
    return this.kyc.estadoDe(id, user);
  }

  @Post(':id/kyc')
  @ApiOperation({
    summary: 'Enviar (o reenviar) la documentación de verificación',
    description:
      'Deja la verificación EN_REVISION. Los archivos que no se manden ' +
      'conservan el valor anterior, para poder corregir solo lo que pidió ' +
      'el superadmin.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        nifCif: { type: 'string', example: 'B12345678' },
        documentoTipo: { type: 'string', example: 'DNI' },
        documentoFrente: { type: 'string', format: 'binary' },
        documentoDorso: { type: 'string', format: 'binary' },
        selfie: { type: 'string', format: 'binary' },
        justificante: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiBadRequestResponse({ description: 'Falta el documento del responsable.' })
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'documentoFrente', maxCount: 1 },
        { name: 'documentoDorso', maxCount: 1 },
        { name: 'selfie', maxCount: 1 },
        { name: 'justificante', maxCount: 1 },
      ],
      { dest: './uploads/kyc/temp' },
    ),
  )
  async kycEnviar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EnviarKycDto,
    @UploadedFiles() archivos: ArchivosKyc,
    @AuthUser() user?: AuthenticatedUser,
  ) {
    return this.kyc.enviar(id, dto, archivos ?? {}, user);
  }

  @Patch(':id/kyc/aprobar')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Aprobar la verificación (solo SUPER_ADMIN)' })
  @ApiNotFoundResponse({ description: 'La empresa no ha enviado documentación.' })
  async kycAprobar(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user?: AuthenticatedUser,
  ) {
    return this.kyc.aprobar(id, user);
  }

  @Patch(':id/kyc/rechazar')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Rechazar la verificación con un motivo (solo SUPER_ADMIN)',
    description: 'El negocio ve el motivo en su panel y puede volver a enviarla.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: { motivo: { type: 'string', example: 'La foto del DNI está ilegible' } },
      required: ['motivo'],
    },
  })
  @ApiBadRequestResponse({ description: 'Falta el motivo del rechazo.' })
  async kycRechazar(
    @Param('id', ParseIntPipe) id: number,
    @Body('motivo') motivo: string,
    @AuthUser() user?: AuthenticatedUser,
  ) {
    return this.kyc.rechazar(id, motivo, user);
  }

  /* ── Monitoreo de Bookmy CRM Pro ───────────────────────────
     No hay cobro automático todavía (ver PlanService, PRO_SE_OFRECE): el
     SUPER_ADMIN carga el vencimiento a mano y EmpresaPlanPagoCron avisa.
     "plan-pagos" va ANTES de @Get(':id') por el mismo motivo que kyc/pendientes. */
  @Get('plan-pagos')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Todos los pagos de Pro (oversight, solo SUPER_ADMIN)' })
  async planPagosTodos(
    @Query('estado') estado?: EstadoPagoPlan,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.empresaPlanPago.listarTodas({
      estado,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('plan-pagos/resumen')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Totales de pagos de Pro (pendientes/vencidas/pagadas)' })
  async planPagosResumen() {
    return this.empresaPlanPago.resumen();
  }

  @Patch('plan-pagos/:pagoId/marcar-pagado')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Marcar un pago de Pro como pagado' })
  async planPagoMarcarPagado(
    @Param('pagoId', ParseIntPipe) pagoId: number,
    @Body() dto: MarcarPagoProDto,
  ) {
    return this.empresaPlanPago.marcarPagado(pagoId, dto?.metodo);
  }

  @Post(':id/plan-pagos')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Registrar un cobro de Pro para una empresa' })
  async planPagosCrear(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CrearEmpresaPlanPagoDto,
    @AuthUser() user?: AuthenticatedUser,
  ) {
    return this.empresaPlanPago.crear(id, dto, user?.userId);
  }

  @Get(':id/plan-pagos')
  @UseGuards(RolesGuard, EmpresaAccessGuard)
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN)
  @ApiOperation({ summary: 'Pagos de Pro de una empresa' })
  async planPagosDeEmpresa(@Param('id', ParseIntPipe) id: number) {
    return this.empresaPlanPago.listarDeEmpresa(id);
  }

  /* ── Cómo cobra online el negocio (Wise o banco) ──────────
     La carga el propio dueño en Configuración. El servicio vuelve a
     comprobar que sea SU empresa (o el superadmin) aunque el rol ya
     filtre acá: así una llamada directa al API no puede leer o pisar
     los datos de otro negocio solo porque también es COMPANY_ADMIN. */
  /* Estático: va antes que las rutas ':id' para que "cuenta-pago" no se
     tome por un id. */
  /* ── Monitoreo de uso de Pro (SUPER_ADMIN) ──────────────── */
  @Get('uso-pro')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Uso del panel de cada negocio con Bookmy CRM Pro (pagado o en prueba)' })
  async usoPro() {
    return this.usoProService.listar();
  }

  @Post('uso-pro/revisar')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Lanza ahora la revisión semanal y envía los avisos que tocan' })
  async usoProRevisar() {
    return this.usoProService.revisarYAvisar();
  }

  @Post(':id/uso-pro/avisar')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Envía a un negocio Pro el aviso de buen uso (o un mensaje propio)' })
  async usoProAvisar(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { mensaje?: string },
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.usoProService.avisarEmpresa(id, user.userId, typeof body?.mensaje === 'string' ? body.mensaje.slice(0, 5000) : undefined);
  }

  @Get('cuenta-pago/bancos')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN)
  @ApiOperation({ summary: 'Bancos que Wise admite como destino en una moneda (p. ej. COP)' })
  async cuentaPagoBancos(@Query('moneda') moneda = 'COP') {
    return this.cuentaPago.bancos(moneda.toUpperCase());
  }

  @Get(':id/cuenta-pago')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN)
  @ApiOperation({ summary: 'Cómo cobra online el negocio (Wise o banco)' })
  async cuentaPagoObtener(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user?: AuthenticatedUser,
  ) {
    return this.cuentaPago.obtener(id, user);
  }

  @Post(':id/cuenta-pago')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN)
  @ApiOperation({ summary: 'Guardar o editar cómo cobra online el negocio' })
  async cuentaPagoGuardar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: GuardarCuentaPagoDto,
    @AuthUser() user?: AuthenticatedUser,
  ) {
    return this.cuentaPago.guardar(id, dto, user);
  }

  // Alta directa de empresas: solo Bookmy. Los negocios entran por /registro.
  @Post()
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Crear una nueva empresa con logo' })
  @ApiResponse({ status: 201, description: 'Empresa creada exitosamente.' })
  @ApiBadRequestResponse({
    description:
      'Datos de entrada inválidos o el nombre de la empresa ya existe.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: CreateEmpresaWithFileDto })
  @UseInterceptors(
    FileInterceptor('logo', {
      dest: './uploads/logos',
    }),
  )
  async create(
    @Body() createEmpresaDto: CreateEmpresaDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.empresaService.create(createEmpresaDto, file);
  }

  @Get()
  @ApiOperation({ summary: 'Obtener todas las empresas' })
  @ApiResponse({ status: 200, description: 'Lista de todas las empresas.' })
  async findAll() {
    return this.empresaService.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener una empresa por su ID' })
  @ApiResponse({ status: 200, description: 'Empresa encontrada.' })
  @ApiNotFoundResponse({ description: 'Empresa no encontrada.' })
  async findOne(@Param('id', ParseIntPipe) id: number) {
    return this.empresaService.findOne(id);
  }

  @Patch(':id')
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN)
  @UseGuards(EmpresaAccessGuard)
  @ApiOperation({
    summary: 'Actualizar una empresa por su ID, incluyendo el logo',
  })
  @ApiResponse({
    status: 200,
    description: 'Empresa actualizada exitosamente.',
  })
  @ApiNotFoundResponse({ description: 'Empresa no encontrada.' })
  @ApiBadRequestResponse({
    description: 'Datos de entrada inválidos o el nombre ya está en uso.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: CreateEmpresaWithFileDto })
  @UseInterceptors(
    FileInterceptor('logo', {
      dest: './uploads/logos',
    }),
  )
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateEmpresaDto: UpdateEmpresaDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.empresaService.update(id, updateEmpresaDto, file);
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar una empresa por su ID (solo SUPER_ADMIN)' })
  @ApiResponse({ status: 204, description: 'Empresa eliminada exitosamente.' })
  @ApiNotFoundResponse({ description: 'Empresa no encontrada.' })
  async remove(@Param('id', ParseIntPipe) id: number) {
    return this.empresaService.remove(id);
  }

  @Patch(':id/bloquear')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Bloquear una empresa (solo SUPER_ADMIN)',
    description:
      'No borra ningún dato: impide el login de sus admins/profesionales ' +
      'y que se reserve en sus sedes hasta que se desbloquee.',
  })
  @ApiBody({
    required: false,
    schema: {
      type: 'object',
      properties: { motivo: { type: 'string', example: 'Falta de pago' } },
    },
  })
  @ApiResponse({ status: 200, description: 'Empresa bloqueada.' })
  @ApiNotFoundResponse({ description: 'Empresa no encontrada.' })
  async bloquear(
    @Param('id', ParseIntPipe) id: number,
    @Body('motivo') motivo?: string,
  ) {
    return this.empresaService.bloquear(id, motivo);
  }

  @Patch(':id/desbloquear')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Desbloquear una empresa (solo SUPER_ADMIN)' })
  @ApiResponse({ status: 200, description: 'Empresa desbloqueada.' })
  @ApiNotFoundResponse({ description: 'Empresa no encontrada.' })
  async desbloquear(@Param('id', ParseIntPipe) id: number) {
    return this.empresaService.desbloquear(id);
  }

  @Patch(':id/logo')
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN)
  @UseGuards(EmpresaAccessGuard)
  @ApiOperation({ summary: 'Actualizar únicamente el logo de una empresa' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        logo: {
          type: 'string',
          format: 'binary',
        },
      },
      required: ['logo'],
    },
  })
  @UseInterceptors(
    FileInterceptor('logo', {
      dest: './uploads/logos',
    }),
  )
  async updateLogo(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.empresaService.updateLogo(id, file);
  }

  @Patch(':id/tema')
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN)
  @UseGuards(EmpresaAccessGuard)
  @ApiOperation({ summary: 'Colores del panel del negocio ({ color: "#0d9d6d" } o { color: null })' })
  async updateTema(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { color?: string | null },
  ) {
    return this.empresaService.updateTema(id, body?.color ?? null);
  }

  @Patch(':id/banner')
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN)
  @UseGuards(EmpresaAccessGuard)
  @ApiOperation({ summary: 'Actualizar la portada (banner) de una empresa' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { banner: { type: 'string', format: 'binary' } },
      required: ['banner'],
    },
  })
  @UseInterceptors(FileInterceptor('banner', { dest: './uploads/banners' }))
  async updateBanner(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.empresaService.updateBanner(id, file);
  }

  @Delete(':id/banner')
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN)
  @UseGuards(EmpresaAccessGuard)
  @ApiOperation({ summary: 'Quitar la portada (banner) de una empresa' })
  async removeBanner(@Param('id', ParseIntPipe) id: number) {
    return this.empresaService.removeBanner(id);
  }
}
