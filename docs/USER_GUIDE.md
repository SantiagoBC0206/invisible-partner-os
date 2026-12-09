# Manual de usuario

## 1. Primer acceso

1. Abre la URL de la aplicación.
2. Crea una cuenta con correo y contraseña (mínimo 8 caracteres).
3. Confirma el correo si tu proyecto lo exige.
4. Al entrar se crea automáticamente **Mi negocio** con dos cuentas
   (principal en tu moneda base y saldo Hotmart USD) y las categorías de gasto.

## 2. Configura lo básico

**Configuración**
- Nombre comercial, razón social y NIT (aparecen en documentos).
- Moneda base (COP por defecto). Consolidará dashboard y reportes.
- Invita a tu equipo con rol Administrador, Operador o Solo lectura.

**Divisas**
- Antes de registrar operaciones en USD con base COP, pulsa **Actualizar TRM**
  o crea una tasa manual.
- Si falta una tasa, el sistema bloquea la operación con un mensaje claro.

**Seguridad**
- En **Configuración → Seguridad de la cuenta** activa **2FA** con Google
  Authenticator, Authy, 1Password o cualquier app TOTP.
- Escanea el QR, guarda el secreto y confirma con el código de 6 dígitos.
- La próxima vez que entres, el sistema pedirá el código antes de mostrar tus
  datos.

**Datos de demostración (opcional)**
- En un espacio vacío, **Configuración → Datos de demostración → Cargar**.
- Sirve para validar dashboard, ventas, finanzas y liquidaciones sin cargar tus
  datos reales.

## 3. Crea el núcleo del negocio

### Creador
**Creadores → Nuevo creador**: nombre, correo, teléfono, país, documento, redes
y notas. El estado puede ser activo, pausado o finalizado.

### Asociación
**Asociaciones → Nueva asociación**:
- Creador y nombre del acuerdo.
- Moneda del acuerdo (normalmente USD).
- Porcentaje operador; el creador recibe el complemento.
- Capital aportado por cada parte.
- Fechas y notas.

Al crearla se genera la **versión 1** de condiciones. Para cambiar porcentajes
después, usa **Nueva versión**; las liquidaciones anteriores conservan las
reglas viejas.

### Producto
**Productos → Nuevo producto**:
- Tipo: curso, ebook, mentoría, membresía u otro.
- Asociación a la que pertenece.
- **ID de producto en Hotmart** (clave para cruzar ventas).
- Precio, moneda y, si aplica, un porcentaje de operador distinto al de la
  asociación.

## 4. Registra ventas

### Manual
**Ventas → Registrar venta**: producto, valor bruto, comisiones, moneda, fecha y
comprador. Si la venta está aprobada, se publica el ingreso y las comisiones en
el libro financiero.

### CSV
**Ventas → Importar CSV**:
- Descarga la plantilla.
- Columnas: `fecha, producto, valor_bruto, moneda, comision, afiliado, estado,
  id_externo, comprador, email, cupon`.
- El producto se busca por nombre o por ID de Hotmart.
- Las filas sin producto quedan **Por revisar**.

### Hotmart
**Ventas → Sincronizar Hotmart** recupera un rango de fechas. El webhook recibe
eventos en tiempo real. Ambos son idempotentes: no duplican ventas.

Usa el icono de billete en **Ventas** para marcar los hitos de fondos:
pendiente en Hotmart, liquidada, retirada y recibida en banco.

### Bandeja de revisión
**Ventas → Por revisar**: asigna el producto correcto. Al hacerlo, la venta se
clasifica y entra a los cálculos de la asociación.

## 5. Controla el dinero

**Finanzas** tiene tres pestañas:

- **Libro de movimientos**: todos los asientos, con cuenta, tipo y valor en
  moneda original y base.
- **Gastos e inversiones**: gastos deducibles, no deducibles, pagados por
  operador, creador o compartidos.
- **Cuentas**: saldos por banco, Hotmart, efectivo o billetera.

**Nuevo movimiento** permite:
- Gasto / inversión: reduce el resultado o aumenta capital.
- Ingreso: se suma a la utilidad.
- Transferencia: mueve dinero entre cuentas con tasa.
- Aporte de capital.

Para corregir un error usa el icono de reverso. **No se edita ni se borra un
movimiento**; se crea el asiento contrario.

## 6. Liquida un periodo

**Liquidaciones → Nueva liquidación**:
1. Elige asociación y periodo.
2. Pulsa **Calcular**. Verás ventas netas, gastos, recuperación de capital,
   distribuible y el reparto.
3. Si todo cuadra, **Crear borrador**.
4. En el detalle, **Aprobar** (bloquea el cálculo).
5. **Registrar pago**: elige cuenta en la misma moneda, referencia y fecha.

Al pagar se crea el egreso y un **comprobante de liquidación**. Un segundo pago
está bloqueado. Una liquidación pagada no se anula: se corrige con ajuste o
reliquidación.

## 7. Documentos

**Documentos → Nuevo documento**: factura interna, cotización, recibo,
comprobante o contrato. Agrega conceptos, impuesto y notas. Usa el icono de
impresora para **Imprimir / Guardar PDF**.

> Es un documento interno. No reemplaza la factura electrónica DIAN.

## 8. Analiza

**Dashboard**:
- Ingreso neto, utilidad, dinero disponible y ventas.
- Margen, ROI, ROAS y tasa de reembolso.
- Evolución mensual, top productos y rendimiento por asociación.
- Alertas: ventas por revisar, liquidaciones pendientes, tasas faltantes y
  pérdidas.

Cambia el periodo con los botones **Este mes / Mes anterior / 90 días / Año**.

## 9. Usa el celular y trabaja sin conexión

- Instala la PWA: menú del navegador → **Instalar aplicación** o **Agregar a
  pantalla de inicio**.
- Sin conexión puedes consultar datos ya cargados y **registrar gastos**; se
  guardan en el dispositivo y se sincronizan al volver la red (barra superior).

## 10. Respaldos

**Configuración → Descargar respaldo** genera un JSON completo. Para copias
automáticas cifradas, instala el agente Windows de `agent/`.

Prueba la restauración al menos cada trimestre.
