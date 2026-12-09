# Política de respaldos y recuperación

## Objetivo

Poder reconstruir la operación completa ante pérdida del proyecto, borrado
accidental o corrupción, sin depender de un único proveedor.

## Componentes

1. **Export completo** desde la aplicación (Configuración → Descargar respaldo).
2. **Agente Windows** que descarga, cifra y retiene copias locales.
3. **Copia externa** opcional: sube los archivos `.ipo` a OneDrive, Google Drive
   o un disco externo.
4. **Base de datos:** Supabase mantiene backups automáticos según el plan.

## Frecuencia y retención

| Tipo | Frecuencia | Retención |
|---|---|---|
| Local diario | Cada 24 h | 14 días |
| Nube diaria | Cada 24 h | 14 días |
| Semanal | 1 por semana | 8 semanas |
| Mensual | 1 por mes | 12 meses |
| Antes de cambio crítico | Manual | Permanente |

## Cifrado

- AES-256-GCM.
- Clave derivada con PBKDF2-HMAC-SHA256, 600.000 iteraciones.
- Sal y nonce aleatorios por archivo.
- La frase secreta nunca se guarda en el repositorio ni en Supabase.
- Cada archivo tiene un `.sha256` para verificar integridad.

## Restauración

1. `python backup_agent.py restore <archivo>.ipo --out C:\IPO-Restore`
2. Revisar los JSON extraídos (conteos y fechas).
3. Importar en un proyecto Supabase de prueba.
4. Validar: número de ventas, suma del libro, liquidaciones pagadas.
5. Solo entonces considerar la copia como verificada.

**Una copia que nunca se ha restaurado no es una estrategia de recuperación.**

## Procedimiento ante incidente

1. Detener escrituras (no borrar nada).
2. Preservar la base y los archivos actuales.
3. Identificar el último respaldo verificado.
4. Restaurar en un entorno separado.
5. Comparar totales y auditoría.
6. Documentar el incidente y las diferencias.
7. Volver a producción solo con validación del operador.

## Prueba trimestral

- [ ] Descargar respaldo manual.
- [ ] Verificar SHA-256 y descifrado.
- [ ] Restaurar en proyecto de prueba.
- [ ] Comparar 3 totales: ventas, gastos y liquidaciones.
- [ ] Registrar fecha y resultado en `docs/DEVELOPMENT_STATUS.md`.

## Limitaciones

- El export incluye datos y documentos referenciados por ruta, pero no los
  archivos binarios almacenados en Supabase Storage. Se recomienda copiarlos por
  separado o mantenerlos en un bucket versionado.
- El plan Free de Supabase puede pausar proyectos inactivos; programa actividad
  o pasa a un plan pago antes de operar en serio.
