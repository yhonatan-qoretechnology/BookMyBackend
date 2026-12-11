import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PlanService } from './plan.service';

export const MODULO_PLATINO_KEY = 'moduloPlatino';

/**
 * Marca un controlador (o una ruta) como parte de Bookmy Platino.
 * El texto es el que se le enseña al negocio si no lo tiene contratado.
 */
export const ModuloPlatino = (nombre: string) =>
  SetMetadata(MODULO_PLATINO_KEY, nombre);

/**
 * Deja pasar solo a quien tenga Platino. Hermano de PlanProGuard: el
 * panel ya esconde Contabilidad a quien no lo tiene, pero eso no impide
 * llamar al API a mano.
 */
@Injectable()
export class PlanPlatinoGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private planService: PlanService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const nombre =
      this.reflector.getAllAndOverride<string>(MODULO_PLATINO_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 'Este módulo';

    const request = context.switchToHttp().getRequest();
    await this.planService.exigirPlatino(request.user, nombre);
    return true;
  }
}
