# Lavandería Nueva Era — control de ventas y pedidos

App web instalable (PWA) que funciona **sin internet**. Todo se guarda en el
navegador de la tablet (IndexedDB). Sin servidor, sin frameworks, sin paso de build.

## Estructura

| Carpeta / archivo | Qué hace |
|---|---|
| `index.html` + `js/app.js` | Primer arranque (crear administración), inicio de sesión |
| `pages/*.html` | Una página por sección. Solo HTML; el menú se genera en `js/shell.js` |
| `js/<seccion>.js` | Lógica de cada página (`venta.js`, `pedidos.js`, `caja.js`, …) |
| `js/db.js` | **Único** lugar del esquema de IndexedDB y de las consultas |
| `js/auth.js` | Usuarios, contraseñas (hash + sal), sesión, permisos |
| `js/shell.js` | Menú, cerrar sesión, protección anti doble toque (todas las páginas) |
| `js/datos-iniciales.js` | Lista de precios inicial. Para que una prenda nueva llegue también a tablets que ya tienen cuenta, agrégala a `CATALOGO` y a `NUEVAS_POR_VERSION` subiendo `VERSION_CATALOGO` (solo agrega si no existe ese nombre; nunca cambia precios) |
| `js/precios-rapidos.js` | Hoja "✏️ Precios" de Vender: editar precios (se guardan solos) y agregar prendas |
| `js/iconos.js` | `Iconos.de(prenda)`: ícono por nombre (o `p.icono`, o el del grupo). Único lugar: Vender, carrito y Productos lo usan |
| `js/recibo.js` | **Único** lugar de recibos: `Recibo.abrir(datos)` muestra el *comprobante para recoger* (pedido por cobrar: sin método de pago, con día/hora y total a pagar) o el *recibo de pago*; imagen, Imprimir, Compartir, y `Recibo.mensaje()` (textos de WhatsApp) |
| `js/cobro-pendiente.js` | Modal para cobrar un pedido que se dejó "paga después" (se usa desde Pedidos) |
| `sw.js`, `js/registrar-sw.js` | Modo sin internet |
| `css/styles.css` | Estilos (las reglas más abajo en el archivo sobrescriben a las de arriba) |

## Cómo publicar una versión nueva

1. Sube `VERSION_SW` en `js/registrar-sw.js` (es la **única** fuente: `sw.js` toma
   de ahí el nombre de su caché).
2. Si agregaste un archivo `.js`/`.html`, añádelo a `ARCHIVOS_ESTATICOS` en `sw.js`.
3. `git push` (GitHub Pages publica solo). La tablet se actualiza al abrir con internet.

## Reglas para que siga rápida con años de datos

- **Nunca** `DB.obtenerTodos()` sobre `ventas`, `detalle_venta` ni `gastos`.
  Usa los índices: `obtenerRangoIndice` (por fecha), `obtenerPorIndice`
  (`cajaId`, `estado`, `clienteId`, `ventaId`…), `ultimosPorIndice` (lo más
  reciente) y `contarPorIndice`. `obtenerTodos` solo para tablas chicas
  (productos, clientes, usuarios, bancos).
- Listas largas: paginar (de 24–50 en 50) con "Ver más"; pedir el detalle solo
  de lo que se muestra.
- Un campo nuevo por el que se vaya a buscar en `ventas` necesita su índice:
  súbelo en `DB_VERSION` y agrégalo en `onupgradeneeded` de `db.js` (se crea
  también en bases ya existentes).
- Las claves booleanas no se pueden indexar en IndexedDB (por eso `cerrada` se filtra en memoria).

- Las ventas se guardan solo con `DB.registrarVenta` (venta + detalle + número de recibo en una sola transacción): si algo falla, no queda una venta a medias.
- El doble toque se controla en un solo lugar, `js/shell.js`. Las acciones nuevas que guarden algo van en `SELECTOR_ACCION`.
- En las pantallas, conectar los botones antes de esperar datos (`await`), para que respondan aunque haya miles de registros.

## Cómo agregar una sección

1. Crea `pages/<nombre>.html` (copia una existente; deja `<nav ... data-activa="<nombre>">` vacío) y `js/<nombre>.js`.
2. Agrégala a `PESTANAS` en `js/shell.js` y a `ARCHIVOS_ESTATICOS` en `sw.js`.

## Datos y modelo (resumen)

- `productos`: `precio` = lavado, `precioSecado`; `porDocena` + `precioPieza`/`precioPiezaSecado` para ropa por docena (media docena = mitad).
- `ventas`: `estado` (`recibido → lavando → secando → listo → entregado`), `cajaId`, `clienteId`, `clienteNombre`. Sin `estado` = entregado (datos viejos).
- Cada línea de venta guarda el nombre completo (`Camisas (media docena) · Lavado`) y el precio de ese momento, así cambiar precios no altera el historial.
- Respaldo: pantalla *Respaldo* exporta/importa todo en un JSON. Los datos viven solo en esa tablet: hacer respaldo seguido.
- **Pago después:** la venta se guarda con `metodoPago:'pendiente'` y `porCobrar:1` (campo numérico porque IndexedDB no indexa booleanos). Al cobrarla (`CobroPendiente`) se quita `porCobrar`, se fija `metodoPago`, `cajaId` de la caja abierta, `fecha`/`fechaPago` = ahora y se conserva `fechaPedido`. Lo "por cobrar" **no** cuenta en caja, Reportes ni "ventas de hoy" hasta que se cobra. En Pedidos se lee por el índice `porCobrar`.
- `fechaEntrega` (inicio del día prometido), `fechaPedido`, `clienteTelefono` (para el botón de WhatsApp/llamar en Pedidos).
- Prendas sin grupo salen en el filtro **Otros** de Vender; el grupo es obligatorio al agregar.
- `entregaConHora`: `fechaEntrega` incluye la hora acordada (si no, es el inicio del día). Tarjeta y depósito siguen en el código pero ocultos en Vender (`hidden`); para volver a mostrarlos, quita `hidden oculto` de esos chips en `pages/venta.html`.
- **Códigos de vendedor (v15):** 3 a 8 números. Se piden SIEMPRE al recibir, cobrar y entregar un pedido (también a la administración; ya no hay "entrar con contraseña"). Sin ningún código creado, `Pin.pedir` muestra un aviso con acceso directo a Usuarios. La cuenta de administración pone su código al crearse. `Pin.exigir(permiso)` guarda quién abrió la sección y `Pin.adminEn(permiso)` dice si fue la administración.
- **Reportes y costos:** solo administración (`permiso "admin"`; no es un interruptor). La lista **💰 Costos** (`PreciosRapidos.abrir({ costos: true })`) se abre desde Productos (si entró la administración) y desde la tarjeta de Ganancia. Cada línea guarda `costoUnitario`, `servicio` y `presentacion`; lo vendido antes de ponerle costo a la prenda usa el costo actual.
- Al cobrar un pedido por cobrar se abre el *recibo de pago* (`Recibo.abrir(..., {tipo:'venta'})`); al dejarlo por cobrar, el *comprobante para recoger*.
