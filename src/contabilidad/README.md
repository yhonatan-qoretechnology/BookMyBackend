# Contabilidad — Bookmy Platino

Módulo de contabilidad del panel. Solo lo usa un negocio con **Bookmy Platino**.
Crece por secciones; cada una vive en su carpeta dentro de `src/contabilidad/`.

| # | Sección | Estado |
|---|---------|--------|
| 7 | **Centro documental** — contratos, facturas, comprobantes y documentos | ✅ `documentos/` |
| 3 | Multiempresa — varias empresas desde una misma cuenta | pendiente |
| 6 | Integración bancaria — importar movimientos y conciliar | pendiente |
| 4 | Portal de clientes — ver facturas, descargar y pagar en línea | pendiente |
| 5 | Portal de proveedores — cargar facturas y consultar pagos | pendiente |
| 2 | Asistente contable — consultas en lenguaje natural | pendiente |
| 1 | Inteligencia artificial — análisis, predicción y gastos inusuales | pendiente |
| 8 | API e integraciones — ecommerce, pasarelas y otras plataformas | pendiente |

El orden no es el del listado comercial: el centro documental va primero porque
los portales, el asistente y la IA necesitan documentos ya guardados.

## Bookmy Platino

Platino es un nivel **por encima de Pro**: incluye todo Pro y además Contabilidad.

- No es un valor nuevo de `PlanEmpresa`. Medio sistema compara `plan === PRO`;
  un tercer valor habría dejado a un negocio Platino sin sus módulos Pro. Son dos
  campos en `Empresa`: `platino` (interruptor) y `platinoHasta` (fin opcional).
- `PlanService.estado()` devuelve `platino` y `platinoHasta`, y con Platino activo
  `planEfectivo` es `PRO`. Caduca solo, al comparar la fecha con hoy.
- Lo enciende el superadmin: `PATCH /empresas/:id/platino { activo, hasta? }`.
  **Todavía no se cobra online**: precio y pago de Platino están por definir.
- Para proteger un controlador: `@ModuloPlatino('Nombre')` + `@UseGuards(PlanPlatinoGuard)`
  (hermanos de `ModuloPro` / `PlanProGuard`).

## Centro documental

`@Controller('contabilidad/documentos')` · roles `COMPANY_ADMIN` y `SUPER_ADMIN`.
Los documentos son de la **empresa**, no de una sede: un administrador de sede no entra.
El superadmin indica la empresa con `empresaId`; al dueño se le ignora y se usa la suya.

| Método | Ruta | Qué hace |
|--------|------|----------|
| GET | `/contabilidad/documentos` | Lista paginada. Filtros: `q`, `tipo`, `desde`, `hasta`, `vence=PRONTO\|VENCIDOS`, `papelera=1` |
| GET | `/contabilidad/documentos/resumen` | Totales, por tipo, espacio usado y cuota, vencimientos, papelera |
| POST | `/contabilidad/documentos` | Subida `multipart/form-data` (campo `archivo` + datos) |
| GET | `/contabilidad/documentos/:id/archivo` | Descarga el archivo |
| PATCH | `/contabilidad/documentos/:id` | Edita los datos (no el archivo) |
| DELETE | `/contabilidad/documentos/:id` | A la papelera |
| POST | `/contabilidad/documentos/:id/restaurar` | Lo recupera |
| DELETE | `/contabilidad/documentos/:id/definitivo` | Borra para siempre (solo desde la papelera) |

Reglas:

- **Tipos de archivo**: PDF, JPG, PNG, WEBP, DOC, DOCX, XLS, XLSX, CSV, XML, TXT y ZIP,
  hasta 20 MB. Se comprueba el contenido, no la extensión ni el `mimetype` que manda
  el cliente (`archivo-documento.ts`).
- **Cuota**: 5 GB por empresa, papelera incluida (`DOCUMENTOS_CUOTA_BYTES`).
- **Duplicados**: se guarda el SHA-256; subir el mismo archivo dos veces responde 409.
- **Papelera**: borrar no borra. El borrado definitivo exige pasar antes por ella.
- **Entre empresas**: un documento ajeno responde el mismo 404 que uno inexistente.

### Dónde se guardan los archivos

No van al espacio web como las fotos y los tickets (`SftpStorageService`), que se
abren con su URL. Van al **almacén privado** (`AlmacenPrivadoService`) y solo salen
por el API, que comprueba sesión, empresa y plan.

| Entorno | Dónde | Variable |
|---------|-------|----------|
| Producción (SFTP) | Carpeta del mismo servidor, **fuera de la raíz web** | `SFTP_PRIVATE_ROOT_PATH` |
| Local (`STORAGE_MODE=local` o sin SFTP) | `./privado` | `PRIVATE_STORAGE_DIR` (opcional) |

**Antes de desplegar:** crear esa carpeta en el servidor SFTP fuera de `public_html`
y poner `SFTP_PRIVATE_ROOT_PATH`. Con SFTP activo y sin esa variable, el centro
documental responde **503** en vez de publicar un contrato o de dejarlo en un disco
que el despliegue borra.

## Puesta en marcha

```bash
npx prisma migrate deploy   # 20261125120000_platino_y_centro_documental
npx prisma generate
```

Luego, como superadmin: `PATCH /empresas/:id/platino` con `{ "activo": true }`
(o desde el panel, en Empresas).

## Pruebas

```bash
npx jest src/contabilidad src/storage/almacen-privado src/data/empresa/plan.service.platino
```
