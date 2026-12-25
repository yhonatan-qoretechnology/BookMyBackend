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
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthUser } from '../../auth/common/decorators/auth-user.decorator';
import { Roles } from '../../auth/common/decorators/roles.decorator';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { ModuloPro, PlanProGuard } from '../empresa/plan-pro.guard';
import {
  ActualizarCuentaMarketplaceDto,
  CrearCuentaMarketplaceDto,
} from './dto/cuenta-marketplace.dto';
import { MarketplacesService } from './marketplaces.service';

/**
 * Tiendas online del negocio (Amazon, eBay) y sincronización de su stock.
 * Conectar cuentas y sincronizar es cosa del dueño: los admins de sede no.
 */
@ApiTags('Stock e insumos')
@Controller('stock/marketplaces')
@UseGuards(RolesGuard, PlanProGuard)
@Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN)
@ModuloPro('Stock e insumos')
export class MarketplacesController {
  constructor(private readonly marketplaces: MarketplacesService) {}

  @Get()
  @ApiOperation({ summary: 'Cuentas de Amazon / eBay conectadas (sin credenciales)' })
  listar(@AuthUser() user: AuthenticatedUser, @Query('empresaId') empresaId?: string) {
    return this.marketplaces.listar(user, empresaId ? Number(empresaId) : undefined);
  }

  @Get('mercados')
  @ApiOperation({ summary: 'Marketplaces que se pueden elegir al conectar' })
  mercados() {
    return this.marketplaces.mercados();
  }

  @Post()
  @ApiOperation({ summary: 'Conectar una cuenta (se comprueban las credenciales)' })
  crear(@AuthUser() user: AuthenticatedUser, @Body() dto: CrearCuentaMarketplaceDto) {
    return this.marketplaces.crear(user, dto);
  }

  @Post('sincronizar')
  @ApiOperation({
    summary: 'Mandar el stock a las tiendas online',
    description:
      'A cada cuenta activa (o solo a cuentaId) le manda, por SKU, la suma del stock de todas las sedes.',
  })
  sincronizar(
    @AuthUser() user: AuthenticatedUser,
    @Query('empresaId') empresaId?: string,
    @Query('cuentaId') cuentaId?: string,
  ) {
    return this.marketplaces.sincronizar(
      user,
      empresaId ? Number(empresaId) : undefined,
      cuentaId ? Number(cuentaId) : undefined,
    );
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Editar una cuenta o renovar sus credenciales' })
  actualizar(
    @AuthUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarCuentaMarketplaceDto,
  ) {
    return this.marketplaces.actualizar(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Desconectar una cuenta' })
  borrar(
    @AuthUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Query('empresaId') empresaId?: string,
  ) {
    return this.marketplaces.borrar(user, id, empresaId ? Number(empresaId) : undefined);
  }
}
