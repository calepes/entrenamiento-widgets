# Entrenamiento Widgets

Cuatro widgets de Scriptable para consultar actividad y composición corporal desde la pantalla de inicio del iPhone. Apple Salud aporta los datos y Health Auto Export los envía al Worker de Health en Cloudflare. Los scripts solo consultan el Worker.

| Script en el iPhone | Tamaño | Contenido |
| --- | --- | --- |
| [Composición corporal.js](composicion-corporal/composicionCorporal.js) | Grande o mediano | Masa magra en kg y grasa corporal en % durante los últimos 60 días. |
| [Mes Combinado.js](mes-combinado/mesCombinado.js) | Pequeño | Calendario del mes con fuerza y deportes de raqueta. |
| [Año Fuerza.js](anual-fuerza/anualFuerza.js) | Pequeño | Sesiones de fuerza por semana del año calendario. |
| [Año Padel.js](anual-padel/anualPadel.js) | Pequeño | Sesiones de deportes de raqueta por semana del año calendario. |

## Composición corporal

En Scriptable, abre **Composición corporal** para ver la vista previa grande. En la pantalla de inicio, añade un widget de Scriptable, elige el tamaño y selecciona el mismo script. Puedes tener ambas vistas a la vez.

- **Grande.** Arriba se ve la masa magra y abajo la grasa corporal. Cada gráfica tiene su propia escala vertical y muestra el valor y la fecha de su última lectura. Las fechas se alinean entre ambas gráficas.
- **Mediano.** Las dos series comparten una gráfica. El eje izquierdo mide kg y el derecho, %. La línea continua corresponde a la masa magra y la discontinua a la grasa.

La ventana incluye hoy y los 59 días anteriores según `America/La_Paz`. Cada punto corresponde a la última medición válida de ese día para esa métrica. Las líneas unen observaciones. Los días sin lectura mantienen su espacio en el eje de fechas y no generan puntos.

### Datos y actualización

El widget consulta `GET /measurements` con fechas de inicio y fin. Lee todas las páginas de `lean_body_mass` (kg) y `body_fat_percentage` (%). Usa la clave `HEALTH_API_KEY` ya configurada en el llavero de Scriptable y la envía en la cabecera `X-Health-Key`. Mantén las credenciales y los datos de salud fuera del repositorio y de la documentación.

Scriptable solicita una actualización al cabo de una hora. iOS decide cuándo ejecutarla. El widget elige la apariencia clara u oscura en cada ejecución.

| Qué aparece | Qué significa |
| --- | --- |
| La fecha del valor es anterior al final de la gráfica | Es la última lectura disponible para esa métrica. Comprueba Apple Salud y la sincronización de Health Auto Export si esperabas otra. |
| Caché | Falló la consulta. Se muestran las lecturas de `composicion-corporal.json` que siguen dentro de los 60 días. La copia está en el almacenamiento local de Scriptable. |
| Sin mediciones | La consulta no devolvió lecturas válidas para el período o la serie indicada. |
| Activa la clave de Health en Scriptable | Falta la clave en el llavero del dispositivo y no hay una copia local utilizable. |

## Pruebas y sincronización

Desde la raíz del repositorio, con Node.js y Python 3, ejecuta las pruebas y compara el script con la carpeta de Scriptable en iCloud Drive.

```sh
node --test scripts/*.test.mjs
python3 scripts/deploy-icloud.py --check --only "Composición corporal.js"
```

Para publicar solo este widget después de revisar los cambios, ejecuta el despliegue y vuelve a comprobar la copia.

```sh
python3 scripts/deploy-icloud.py --only "Composición corporal.js"
python3 scripts/deploy-icloud.py --check --only "Composición corporal.js"
```

El [script de despliegue](scripts/deploy-icloud.py) conserva el icono de Scriptable. Sin `--only` procesa los cuatro widgets. Un push a GitHub no actualiza iCloud. La opción `--check` compara archivos en la Mac. Para verificar la presentación en el iPhone, revisa ambos tamaños, la separación de los ejes y el aviso de caché sin conexión.

Consulta el [historial de cambios](CHANGELOG.md) y las [notas del diseño original](HANDOFF.md).
