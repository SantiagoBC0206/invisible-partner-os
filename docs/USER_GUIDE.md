# Manual de usuario — Invisible Partner OS 2.0

## 1. Primer acceso

La aplicación es privada: **no hay registro público**. El propietario o un
administrador debe invitarte desde **Configuración → Equipo**.

1. Abre la URL de la aplicación.
2. Si recibiste una invitación, revisa el correo y crea tu contraseña.
3. Si ya tienes cuenta, inicia sesión.
4. Si olvidaste la contraseña, usa **Olvidé mi contraseña**.

Al entrar por primera vez en una base vacía se crea **Mi negocio** con dos
cuentas (principal en tu moneda base y saldo Hotmart USD) y las categorías de
gasto iniciales.

## 2. Apariencia y navegación

- **Tema:** botón de sol/luna en la esquina superior derecha. Alterna claro,
  oscuro y preferencia del sistema. La elección se guarda en tu perfil.
- **Barra lateral:** permanece oculta para ganar espacio. Pasa el cursor por la
  esquina superior izquierda para mostrarla. Usa el pin para dejarla fija.
- **Móvil:** usa el botón de menú (☰); no depende de hover.
- **Búsqueda global:** `Ctrl + K` (Windows/Linux) o `Cmd + K` (Mac).
- **Campana:** obligaciones vencidas, tasas desactualizadas y alertas del negocio.

## 3. Configuración del workspace

**Configuración → General**:

- Nombre comercial, razón social, NIT y país.
- Moneda base (consolida dashboard y reportes).
- Zona horaria y formato regional.
- Logo, color de marca y prefijo documental.
- Preferencias de notificaciones.

Cada workspace es independiente. Si perteneces a varios, cambia desde el
selector de la barra superior.

**Configuración → Equipo**:

- Invitar por correo con rol **Administrador**, **Operador** o **Solo lectura**.
- Cambiar rol y revocar acceso.
- El último owner no puede eliminarse ni degradarse.

**Configuración → Seguridad**:

- Activar 2FA con Google Authenticator, Authy o 1Password.
- Ver último acceso y cerrar todas las sesiones.
- Consultar eventos de seguridad.

## 4. Creadores, asociaciones y productos

### Creador

**Creadores → Nuevo creador**: nombre, correo, teléfono, país, documento, redes
y notas. Estados: activo, pausado o finalizado. La ficha muestra sus
asociaciones, productos, ventas y rendimiento.

### Asociación

**Asociaciones → Nueva asociación**:

- Creador y nombre del acuerdo.
- Moneda del acuerdo.
- Porcentaje operador; el creador recibe el complemento.
- Capital aportado por cada parte.
- Fechas, condiciones y notas.

Se crea la **versión 1**. Para cambiar porcentajes usa **Nueva versión**: las
operaciones y liquidaciones históricas conservan las reglas anteriores.

### Producto

**Productos → Nuevo producto**:

- Tipo: curso, ebook, mentoría, membresía, servicio u otro.
- Asociación y creador.
- **ID de producto en Hotmart** (clave para cruzar ventas).
- Precio, moneda y override de reparto si aplica.

## 5. Ventas

### Manual

**Ventas → Registrar venta**: producto, valor bruto, comisiones, afiliados,
moneda, fecha y comprador. Si queda aprobada, se publica el ingreso y las
comisiones en el libro.

### CSV

**Ventas → Importar CSV**. Columnas:

```
fecha, producto, valor_bruto, moneda, comision, afiliado, estado,
id_externo, comprador, email, cupon
```

El producto se busca por nombre o ID de Hotmart. Las filas sin producto quedan
**Por revisar**.

### Hotmart

**Configuración → Hotmart → Nueva conexión**:

1. Etiqueta de la cuenta.
2. Client ID y Client Secret.
3. Token de webhook (se genera o se define).
4. Guarda y copia la URL `?connection=<id>` y el header
   `X-HOTMART-HOTTOK`.

Cada workspace y cada conexión tienen credenciales independientes. **Ventas →
Sincronizar Hotmart** recupera un rango; el webhook recibe eventos en tiempo
real. Ambos evitan duplicados.

### Bandeja de revisión

**Ventas → Por revisar**: asigna el producto correcto. La venta hereda
asociación y creador, y entra a los cálculos.

### Correcciones

- **Anular** una venta deja auditoría y evita que reaparezca en una sync.
- Si la venta ya generó movimientos, se usa reverso.
- **Eliminar** solo se permite cuando no hay dependencias financieras.

## 6. Finanzas

**Finanzas** tiene tres pestañas:

- **Libro de movimientos:** asientos con cuenta, tipo, moneda original y base.
- **Gastos e inversiones:** deducibles, no deducibles, pagados por operador,
  creador o compartidos, con comprobante.
- **Cuentas:** banco, efectivo, billetera, Hotmart o plataforma, en cualquier
  moneda.

**Nuevo movimiento** permite gasto, ingreso, transferencia y aporte de capital.

### Reglas de corrección

- Un asiento contabilizado **no se edita ni se borra**.
- Usa **Reverso** con motivo; se crea el asiento contrario.
- Los saldos se recalculan y la auditoría conserva ambos movimientos.

## 7. Inversiones

### Cartera de acciones

**Inversiones → Nueva cartera** (por ejemplo “Portafolio USD”).

Dentro de la cartera:

1. **Nuevo activo:** símbolo (NVDA, AAPL…), nombre, mercado, moneda y precio
   actual manual.
2. **Comprar / Vender:** cantidad, precio, comisión y cuenta de origen.
3. **Dividendo:** monto y fecha.
4. **Actualizar precio:** registra la fecha y la fuente `manual`.

La pantalla muestra:

- capital invertido,
- valor actual,
- P&L realizado y no realizado,
- rendimiento porcentual,
- distribución por activo,
- historial de operaciones.

> Los precios son manuales: no son cotizaciones en tiempo real. La fecha de la
> última valoración se muestra en la cartera y genera alerta cuando envejece.

### Inversiones de capital del negocio

Se registran como aportes en **Finanzas → Nuevo movimiento → Aporte de capital**,
separadas del efectivo disponible y de la cartera bursátil.

## 8. Pagos y obligaciones

**Pagos y obligaciones** reemplaza el antiguo módulo de liquidaciones.

- **Nueva obligación:** beneficiario (creador, proveedor o tercero), concepto,
  monto, moneda y vencimiento.
- **Pagar:** total o parcial, con cuenta, método, referencia y fecha.
- **Anular pago:** restaura el saldo pendiente y deja auditoría.
- Los vencimientos aparecen en la campana y en el dashboard.

No se puede pagar dos veces la misma referencia.

## 9. Divisas

**Divisas**:

- TRM oficial USD/COP automática.
- Cotizaciones de mercado para EUR, MXN, GBP, BRL, CAD, ARS, CLP y PEN.
- Cruces a la moneda base.
- Estado de la fuente, vigencia y antigüedad.
- Conversor manual.

La actualización ocurre al iniciar y cada 15 minutos mientras la app está
abierta. Si una fuente falla, se conserva la última tasa válida y se advierte.

Cada operación guarda la tasa aplicada; cambiar una tasa no altera el pasado.

## 10. Documentos

**Documentos → Nuevo documento**:

- Factura interna, cotización, recibo, contrato u otro.
- Cliente/beneficiario, conceptos, impuestos informativos y notas.
- Moneda, fecha y vencimiento.
- Estado: borrador, emitido, anulado.

La numeración es por workspace: `IPO-FAC-2026-00001`.

**Imprimir/PDF** usa la vista del navegador con logo, color y datos fiscales.
Los documentos emitidos no se borran: se anulan.

## 11. Dashboard

Muestra:

- ventas, ingresos netos, utilidad, gastos y margen;
- dinero disponible, por recibir y por pagar;
- capital invertido y valor de cartera;
- ROI, ROAS, ticket promedio y tasa de reembolsos;
- evolución mensual, top productos y comparativos;
- alertas de ventas sin clasificar, sync fallida, obligaciones vencidas, tasas o
  valoraciones desactualizadas y pérdidas.

## 12. Asistente

Botón flotante en la esquina inferior derecha.

Puede:

- consultar ventas, gastos, utilidad, saldos, cartera, tasas y obligaciones;
- comparar periodos;
- preparar ventas, gastos, ingresos, compras/ventas de acciones, pagos,
  clasificaciones y documentos.

Flujo seguro:

1. Interpreta la instrucción.
2. Consulta datos reales del workspace.
3. Prepara la operación y muestra un resumen.
4. **Tú confirmas o cancelas.**
5. Se ejecuta con las RPC protegidas y queda en auditoría.

El asistente no compra acciones reales, no transfiere dinero y no accede a
credenciales. Sin clave de IA responde consultas deterministas; con clave
configurada en **Configuración → IA** mejora las respuestas abiertas.

Ejemplos:

```
¿Cuánto hemos ganado este mes?
Registra un gasto de 200.000 pesos en publicidad.
Compra 2 acciones de NVIDIA a 180 dólares cada una.
¿Cómo está rindiendo mi cartera?
Compara las ventas de este mes con el anterior.
```

## 13. Offline

- La app es instalable (PWA) en escritorio y Android.
- El indicador de conexión muestra el estado.
- Puedes registrar **gastos e ingresos** sin conexión; quedan en cola y se
  sincronizan al volver.
- Las consultas previamente cargadas se conservan en caché.
- Una operación pendiente se identifica como tal hasta que el servidor la
  confirma.

## 14. Respaldos

**Configuración → Respaldos**:

- **Descargar respaldo:** JSON completo.
- **Restaurar:** crea un workspace nuevo; no modifica el original.
- Historial de respaldos y validación de integridad.

Los archivos binarios de los comprobantes adjuntos no se incluyen en el JSON;
los demás datos y referencias sí se restauran.

Para respaldos automáticos en Windows usa el agente de `agent/` con el
Programador de tareas. El archivo se cifra con AES-256-GCM.

## 15. Eliminación segura

Antes de eliminar, la app:

1. Explica qué se borrará.
2. Verifica dependencias.
3. Ofrece archivar o anular cuando hay historial.
4. Pide confirmación y motivo.
5. Registra la acción en auditoría.

La historia financiera no se borra: se revierte.
