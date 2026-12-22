import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_REGEX,
} from '../../auth/common/validators/password.decorator';
import {
  contactoEnmascarado,
  contrasenaFuerte,
  emailCompleto,
  enmascararEmail,
  enmascararTelefono,
  formasDelTelefono,
  telefonoCompleto,
} from './privacidad-negocio';

describe('privacidad del asistente del negocio · contacto enmascarado', () => {
  it('del teléfono solo quedan las tres últimas cifras', () => {
    expect(enmascararTelefono('+34 600 123 678')).toBe('…678');
    expect(enmascararTelefono('612')).toBeNull();
    expect(enmascararTelefono(null)).toBeNull();
  });

  it('del email, la primera letra y el dominio', () => {
    expect(enmascararEmail('ana.lopez@gmail.com')).toBe('a***@gmail.com');
    expect(enmascararEmail('sin-arroba')).toBeNull();
    expect(enmascararEmail('@gmail.com')).toBeNull();
  });

  it('el contacto junta los dos, sin ningún dato entero', () => {
    const contacto = contactoEnmascarado('600123678', 'ana.lopez@gmail.com');
    expect(contacto).toBe('…678 · a***@gmail.com');
    expect(contacto).not.toContain('600123678');
    expect(contacto).not.toContain('ana.lopez');
    expect(contactoEnmascarado(null, null)).toBeNull();
  });
});

describe('privacidad del asistente del negocio · email y teléfono completos', () => {
  it('un email entero, en minúsculas; un trozo no', () => {
    expect(emailCompleto('  Ana.Lopez@Gmail.com ')).toBe('ana.lopez@gmail.com');
    expect(emailCompleto('ana@gmail')).toBeNull();
    expect(emailCompleto('ana@')).toBeNull();
    expect(emailCompleto('ana lopez@gmail.com')).toBeNull();
  });

  it('un teléfono de 7 a 15 cifras; con letras o más corto, no', () => {
    expect(telefonoCompleto('+34 600-123.678')).toBe('+34600123678');
    expect(telefonoCompleto('(601) 2345678')).toBe('6012345678');
    expect(telefonoCompleto('123456')).toBeNull();
    expect(telefonoCompleto('600 12x 678')).toBeNull();
    expect(telefonoCompleto('1234567890123456')).toBeNull();
  });

  it('las formas de un teléfono son todas enteras (nunca un trozo)', () => {
    expect(formasDelTelefono('+34 600 123 678')).toEqual([
      '+34 600 123 678',
      '+34600123678',
      '34600123678',
    ]);
    expect(formasDelTelefono('600')).toEqual([]);
  });
});

describe('privacidad del asistente del negocio · contraseña del alta', () => {
  it('cumple la política de Bookmy (mayúscula, minúscula, cifra y símbolo)', () => {
    for (let i = 0; i < 200; i++) {
      const c = contrasenaFuerte();
      expect(c).toHaveLength(20);
      expect(PASSWORD_REGEX.test(c)).toBe(true);
      expect(c).toMatch(/[A-Z]/);
      expect(c).toMatch(/[a-z]/);
      expect(c).toMatch(/\d/);
      expect(c).toMatch(/[^A-Za-z0-9]/);
    }
  });

  it('nunca se repite y respeta los límites de largo', () => {
    const vistas = new Set(
      Array.from({ length: 500 }, () => contrasenaFuerte()),
    );
    expect(vistas.size).toBe(500);
    expect(contrasenaFuerte(3)).toHaveLength(12);
    expect(contrasenaFuerte(500)).toHaveLength(PASSWORD_MAX_LENGTH);
  });
});
