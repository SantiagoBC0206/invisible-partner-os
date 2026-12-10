# Requisitos

## Actores

| Actor | Permisos |
|---|---|
| Propietario (`owner`) | Todo, incluido eliminar espacio y miembros |
| Administrador (`admin`) | Equipo, configuración, operación y finanzas |
| Operador (`operator`) | Creadores, asociaciones, productos, ventas, gastos y pagos |
| Solo lectura (`viewer`) | Consulta dashboard, catálogo, ventas, finanzas y documentos |

## Funcionales

### Autenticación
- Registro con correo y contraseña, inicio y cierre de sesión.
- Recuperación de contraseña por correo.
- Sesión persistente y refresco automático.
- Aislamiento por espacio de trabajo mediante RLS.

### Creadores
- CRUD con nombre, correo, teléfono, país, documento, redes y notas.
- Estado activo / pausado / finalizado.
- Búsqueda por nombre o correo.

### Asociaciones
- Una asociación pertenece a un creador.
- Porcentajes operador/creador que suman 100%.
- Capital aportado por cada parte y recuperación previa.
- Versiones de condiciones con vigencia; la versión usada queda congelada en
  cada cálculo histórico.
- Moneda propia del acuerdo.

### Productos
- Curso, ebook, mentoría, membresía u otro.
- Precio y moneda, ID de Hotmart, estado, lanzamiento.
- Pertenencia a una asociación.
- Override opcional del porcentaje del operador.

### Ventas
- Alta manual, importación CSV, webhook y sincronización Hotmart.
- Estados: pendiente, aprobada, reembolsada, contracargo, cancelada.
- Distinción de dinero: vendido, aprobado, reembolsado, liquidado por Hotmart,
  retirado y recibido en banco.
- Bandeja de revisión cuando falta producto o asociación.
- Sin duplicados por identificador externo.

### Finanzas
- Cuentas bancarias, Hotmart, efectivo, billetera.
- Ingresos, gastos, inversiones y aportes de capital.
- Transferencias entre cuentas con tasa.
- Libro inmutable con reversos.
- Gastos deducibles y no deducibles; pagados por operador, creador o 50/50.

### Liquidaciones
- Vista previa reproducible antes de crear.
- Líneas por producto.
- Aprobación y bloqueo.
- Pago único con cuenta, referencia y fecha.
- Comprobante automático.
- Anulación solo antes del pago.

### Divisas
- Tasas históricas por par, fuente y fecha.
- TRM automática USD→COP.
- Conversor.
- Congelamiento de tasa por operación.

### Documentos
- Facturas internas, cotizaciones, recibos, comprobantes y contratos.
- Numeración automática.
- Impresión / guardado como PDF del navegador.
- Estado borrador, emitido, pagado, anulado.

### Analítica
- Ingreso bruto, reembolsos, comisiones, neto, gastos, utilidad.
- ROI, ROAS, margen, ticket promedio, tasa de reembolso.
- Serie mensual, top productos, rendimiento por asociación.
- Alertas de revisión, obligaciones vencidas, tasas faltantes y pérdidas.

### Plataforma
- PWA instalable en Windows y Android.
- Consulta offline de datos cacheados.
- Cola local de gastos con reintento.
- Export completo y agente Windows cifrado.

## No funcionales

- Precisión monetaria absoluta (enteros, sin coma flotante).
- Cálculos críticos en servidor.
- RLS en todas las tablas.
- Auditoría de cambios en entidades de negocio.
- Respuesta típica < 1 s en consultas de lista (hasta 500 filas).
- Compatible con Chrome/Edge actuales y Android 10+.
- Infraestructura inicial gratuita.
- Documentación y migraciones versionadas.

## Fuera de alcance (v1)

- Facturación electrónica DIAN.
- Conciliación bancaria automática.
- App nativa iOS/Android.
- Multi-moneda con contabilidad por partida doble completa.
- Firma digital de contratos.
