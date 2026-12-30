import { ThrottlerStorage } from '@nestjs/throttler';

/**
 * El almacén de @nestjs/throttler (6.5.0) guarda juntos los relojes de todos
 * los que comparten nombre de límite. Cuando a una persona se le acaba el
 * bloqueo los borra todos: la cuenta de las demás ya no baja y les llega un
 * 429 sin haberse pasado. Con la clave como nombre, cada una lleva los suyos.
 */
export function conRelojesPropios(almacen: ThrottlerStorage): ThrottlerStorage {
  return {
    increment: (clave, ttl, limite, bloqueo) =>
      almacen.increment(clave, ttl, limite, bloqueo, clave),
  };
}
