import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthUser } from '../../auth/common/decorators/auth-user.decorator';
import { Roles } from '../../auth/common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { CreateServiceSedeProfesionalDto } from './dto/create-service-sede-profesional.dto';
import { UpdateServiceSedeProfesionalDto } from './dto/update-service-sede-profesional.dto';
import { ServiceSedeProfesionalService } from './service-sede-profesional.service';

@ApiTags('ServiceSedeProfesional')
@Controller('service-sede-profesional')
export class ServiceSedeProfesionalController {
  constructor(
    private readonly serviceSedeProfesionalService: ServiceSedeProfesionalService,
  ) {}

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
  @ApiOperation({
    summary: 'Crea una nueva relación entre servicio, sede y profesional.',
  })
  @ApiResponse({ status: 201, description: 'Relación creada exitosamente.' })
  create(
    @Body()
    createServiceSedeProfesionalDto: CreateServiceSedeProfesionalDto,
    @AuthUser() user?: AuthenticatedUser,
  ) {
    return this.serviceSedeProfesionalService.create(
      createServiceSedeProfesionalDto,
      user,
    );
  }

  @Get()
  /* Son de todas las empresas: solo para el superadmin */
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Obtiene todas las relaciones.' })
  findAll() {
    return this.serviceSedeProfesionalService.findAll();
  }

  @Get(':id')
  /* Son de todas las empresas: solo para el superadmin */
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Obtiene una relación por su ID.' })
  @ApiResponse({ status: 200, description: 'Relación encontrada.' })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.serviceSedeProfesionalService.findOne(id);
  }

  @Get('by-sede/:sedeId/by-profesional/:profesionalId')
  @UseGuards(JwtAuthGuard)
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
  @ApiOperation({
    summary:
      'Lista todos los servicios de una sede y marca cuáles están asignados a un profesional.',
  })
  @ApiQuery({
    name: 'language',
    enum: ['es', 'en'],
    required: false,
    description: 'Idioma de las traducciones a devolver (por defecto: es)',
  })
  @ApiResponse({
    status: 200,
    description: 'Listado de servicios con asignado=true/false',
  })
  findServiciosConAsignacion(
    @Param('sedeId', ParseIntPipe) sedeId: number,
    @Param('profesionalId', ParseIntPipe) profesionalId: number,
    @Query('language') language: string = 'es',
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.serviceSedeProfesionalService.findServiciosConAsignacion(
      sedeId,
      profesionalId,
      language,
      user,
    );
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
  @ApiOperation({ summary: 'Actualiza una relación por su ID.' })
  @ApiResponse({ status: 200, description: 'Relación actualizada.' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body()
    updateServiceSedeProfesionalDto: UpdateServiceSedeProfesionalDto,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.serviceSedeProfesionalService.update(
      id,
      updateServiceSedeProfesionalDto,
      user,
    );
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
  @ApiOperation({ summary: 'Elimina una relación por su ID.' })
  @ApiResponse({ status: 200, description: 'Relación eliminada.' })
  remove(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.serviceSedeProfesionalService.remove(id, user);
  }
}
