# Plan preliminar: app de finanzas personales y familiares

> Versión 0.2 · 4 de diciembre de 2026 · Documento de trabajo para revisar y ajustar.
> Cambios en 0.3: decididos los dos pendientes (reembolso parcial a MSI y selector de espacios) y sección de diseño mobile-first (6.1).
> Cambios en 0.2: base de datos confirmada (Drizzle + Turso), preguntas abiertas resueltas (sección 11), reembolsos, ahorros como forma de pago, varios grupos por persona, sin importación de Excel.
> Las marcas **[Supuesto]** son decisiones que tomé yo para poder avanzar; corrígelas si no aplican.
> Las capturas de Excel se usaron solo como referencia de la idea, no del diseño.

---

## 1. La idea en una frase

Una app web donde cada persona lleva **su plan personal** (ingresos, gastos, deudas, ahorros, formas de pago y movimientos) y, además, puede pertenecer a un **grupo familiar** con su propio plan. Las dos cosas están **conectadas pero separadas**: lo que pago por la familia cuenta como gasto de la familia y, a la vez, se descuenta de mi dinero personal, sin que nadie del grupo vea mis finanzas personales.

El corazón de la app es una sola pantalla: **presupuesto vs. real por periodo** (quincena o mes), alimentada por un registro de movimientos muy rápido de capturar.

### Principios

1. **Capturar debe tomar segundos.** Si registrar un gasto es tedioso, nadie lo hace.
2. **Todo lo que se pueda derivar, se deriva.** Totales, saldo anterior, avance de deudas y ahorros, aportaciones: se calculan a partir de los movimientos, no se escriben a mano.
3. **El pasado no se toca.** Cambiar un monto o una frecuencia aplica "a partir de" una fecha.
4. **Desactivar antes que borrar.** Desactivar conserva el historial; borrar es definitivo y se confirma.
5. **Privacidad por defecto.** Cada dato pertenece a un espacio; solo los miembros de ese espacio lo ven.
6. **Mobile-first y responsive.** Se diseña primero para celular, luego tablet y escritorio. Es una web app moderna que se usa sobre todo desde el teléfono (sección 6.1).

---

## 2. Base de datos: Drizzle + Turso (decidido)

Al verificar el estado actual encontré que **Astro DB fue deprecado en Astro 6.5 y ya no se mantiene**. La propia documentación recomienda usar directamente un cliente como **Drizzle** o Kysely ([docs v6 de Astro DB](https://v6.docs.astro.build/en/guides/astro-db/)). Además, Astro Studio cerró en 2025 y lo que recomendaron fue usar **Turso** (libSQL) como base remota ([Goodbye Studio](https://astro.build/blog/goodbye-astro-studio/)).

**Decidido: Drizzle ORM + libSQL (Turso) en lugar de Astro DB.**

- Astro DB por dentro **era Drizzle sobre libSQL**, así que lo que ibas a aprender (definir tablas en TypeScript, consultas tipadas, seeds) es prácticamente lo mismo, pero sin depender de un paquete abandonado.
- Better Auth tiene adaptador oficial para Drizzle con SQLite, así que auth y datos comparten la misma base y el mismo esquema.
- Drizzle trae migraciones reales (`drizzle-kit`), algo que Astro DB manejaba de forma limitada (renombrar una tabla requería varios pasos manuales).

Si aun así quieres usar Astro DB para aprenderlo, funciona: tablas en `db/config.ts` con `defineTable` y `column`, datos de prueba en `db/seed.ts`, y en producción las variables `ASTRO_DB_REMOTE_URL` y `ASTRO_DB_APP_TOKEN` apuntando a Turso, con `astro db push --remote` y `astro build --remote`. Se descartó por no tener mantenimiento.

### Cómo se ve la base de datos con Drizzle (conceptual, sin código de la app)

- **Esquema en TypeScript**, un archivo por módulo dentro de `src/server/db/schema/` (ingresos, movimientos, etc.) y un `index.ts` que los reexporta.
- **Desarrollo local:** un archivo SQLite (`file:local.db`) o una base de Turso de desarrollo. Sin internet también funciona.
- **Producción:** una base en Turso (plan gratuito, sobra para uso familiar). La app se conecta con `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN` como variables de entorno en Netlify.
- **Migraciones:** `drizzle-kit generate` crea archivos SQL versionados en `drizzle/` (se suben al repo) y `drizzle-kit migrate` los aplica. Nunca se edita la base a mano.
- **Seeds:** un script `src/server/db/seed.ts` que carga categorías predefinidas y datos de prueba en local. Las categorías predefinidas de producción se crean al dar de alta un espacio, no por seed.

---

## 3. Stack

| Pieza | Elección | Nota |
|---|---|---|
| Framework | **Astro** (versión estable actual) con `output: 'server'` | Páginas protegidas se renderizan en servidor. |
| Interactividad | **Islas de React** | Solo donde hay interacción: tabla, formularios, gráficas. |
| API | **Endpoints de Astro** en `src/pages/api/` | Alternativa a evaluar: **Astro Actions** (validación con zod integrada, menos código repetido para formularios). Pueden convivir. |
| Base de datos | **Drizzle ORM + libSQL/Turso** | Ver sección 2. |
| Auth | **Better Auth** con Google | Ver sección 4. |
| Estilos | **SASS** (módulos `.module.scss` + estilos globales) | Sin Tailwind ni librerías de CSS. |
| Deploy | **Netlify** con `@astrojs/netlify`, plan gratis, subdominio `*.netlify.app` | Astro 6+ requiere Node 22. Variables de entorno en tiempo de ejecución con `process.env`, no `import.meta.env` ([changelog Netlify](https://www.netlify.com/changelog/2026-03-10-astro-6/)). |

---

## 4. Autenticación y privacidad

### Login con Google: Better Auth

**[Recomendación]** Better Auth sobre Auth.js porque:

- Tiene guía oficial para Astro y adaptador de Drizzle con SQLite, así que las tablas de usuarios y sesiones viven en la misma base.
- Sus *hooks* permiten rechazar el alta de un usuario que no esté permitido, que es justo lo que necesitamos.
- Auth.js en Astro depende de un paquete comunitario (`auth-astro`) y su desarrollo se ha movido hacia Better Auth.

### ¿Quién puede entrar?

**Nadie entra si no está invitado.** Dos mecanismos:

1. **Lista de correos permitidos** (`allowed_email`): tú agregas tu correo y el de tus familiares desde una pantalla de admin o desde una variable de entorno inicial.
2. **Enlace de invitación**: el miembro de un grupo genera un enlace (`/invitacion/<token>`), lo manda por WhatsApp, y quien lo abre e inicia sesión con Google queda agregado. El token es de un solo uso, caduca (por ejemplo, 7 días) y se guarda *hasheado*. Sin servicio de correo.

Si alguien inicia sesión con Google sin estar en la lista ni traer invitación válida, se rechaza el alta.

### Modelo de privacidad: "espacios"

Esta es la decisión de arquitectura más importante del documento:

> **Todo dato financiero pertenece a un `espacio`.** Cada usuario tiene automáticamente un espacio *personal* (solo él es miembro). Un grupo familiar es otro espacio, de tipo *familiar*, con varios miembros.

Así, la regla de permisos es una sola: **puedes ver y editar un dato si eres miembro del espacio al que pertenece.** Ingresos, conceptos, movimientos, deudas y ahorros funcionan igual en lo personal y en lo familiar; no hay que programar todo dos veces.

Lo único que cruza entre espacios es controlado por el servidor (sección 5.7): las formas de pago que compartes, tu aportación y el reflejo de lo que pagaste por la familia.

### Permisos centralizados

- `src/middleware.ts`: lee la sesión de Better Auth, la pone en `Astro.locals`, y redirige a `/login` si la ruta es privada.
- `src/server/permissions.ts`: funciones como `requireMember(userId, spaceId)` y `requireOwner(...)`. **Toda** consulta pasa por un servicio que recibe el `spaceId` y valida membresía antes de tocar la base. Ningún endpoint consulta la base directo.

---

## 5. Módulos

### 5.1 Configuración del espacio

- Nombre, tipo (personal/familiar) y **tipo de periodo**: quincenal o mensual.
- **[Supuesto]** Quincena 1 = días 1 al 15, quincena 2 = día 16 al fin de mes. En tu Excel las columnas son fechas de pago (30-nov, 15-dic, 31-dic); se pueden mostrar así como etiqueta.
- Moneda: **MXN únicamente [Supuesto]**. Zona horaria: `America/Mexico_City`.

### 5.2 Formas de pago

- Tipo padre: **Efectivo** (incluye transferencias y débito) o **TDC**.
- Nombre libre: "Efectivo", "TDC Stori", "TDC Didi".
- Si es TDC: **día de corte** y **día límite de pago**. Opcional: límite de crédito y un **tope ideal de gasto** por periodo (para alertas).
- Dueño: el usuario que la crea. Opción **"compartir con mis grupos"**: aparece en el grupo como "TDC Stori (Emmanuel)".
- **Ahorros como forma de pago**: opción por plan de ahorro, "usar como forma de pago". Así el ahorro de emergencia médica aparece al registrar un gasto médico y, si lo eliges, el gasto se descuenta de ese ahorro (no del efectivo del periodo). Aplica a cualquier ahorro.
- **Sin cuentas de débito separadas**: "Efectivo" es una sola bolsa por persona (incluye débito y transferencias). Si algún día se quiere separar, se agrega otra forma de pago tipo efectivo.
- **[Supuesto]** Un espacio familiar también puede tener formas de pago sin dueño con cuenta en la app, por ejemplo "TDC Stori (mamá)" si tu mamá no usa la app. Lo vi en tus capturas.

### 5.3 Ingresos

- Concepto libre bajo la categoría padre "Ingreso" (salario, mesada, préstamo recibido, apoyo, etc.). Todo suma igual.
- **Frecuencia** (ver 5.9): una o varias veces al mes eligiendo los días, anual, o variable (sin fecha fija, se registra cuando llega).
- **Montos con vigencia**: el monto se guarda en una tabla de versiones con fecha "a partir de". Un aumento de 14,000 a 15,000 desde el 1 de marzo crea una versión nueva; enero y febrero siguen mostrando 14,000.
- Acciones: editar (con fecha de vigencia), **desactivar** (deja de proyectarse, se conserva el historial) y **borrar** (definitivo, con confirmación; si ya tiene movimientos, sugerimos desactivar).
- "Saldo anterior" **no se captura**: se calcula como lo que sobró del periodo anterior.

### 5.4 Pagos y gastos (el presupuesto)

- **Categorías** (grupos): predefinidas al crear el espacio (Gastos fijos, Hogar, Ocio, Emergencias…) y personalizables. Se pueden crear desde el formulario del concepto, sin salir.
- **Conceptos** dentro de cada categoría: luz, agua, gas, gasolina, internet, renta, etc. Hay plantillas sugeridas que el usuario marca al empezar.
- Cada concepto tiene **monto estimado/tope** (con vigencia, igual que ingresos) y **frecuencia**: quincenal, mensual en día X, fin de mes, bimestral (pares o impares), anual, variable.
- **Alertas**: si el real de un concepto supera su tope, o si el total presupuestado supera los ingresos del periodo, se muestra un aviso fijo en la tabla. Nunca bloquea el registro.
- Botón **"Nuevo pago/gasto"**: concepto, categoría, monto esperado, frecuencia.

### 5.5 Deudas

Tres tipos, todos aparecen en la sección "Deudas" de la tabla:

1. **Préstamo / deuda libre**: total, a quién, monto ideal de pago y frecuencia. La app estima en cuántos periodos se liquida. Los pagos son libres (pago febrero, no pago marzo, pago doble en junio).
2. **Compra a plazos en efectivo**: nace desde un movimiento (los zapatos de 700, 200 por quincena, primer pago tal fecha). Se crean automáticamente los pagos programados.
3. **TDC**: cada compra con tarjeta se suma a la deuda de esa tarjeta en el corte que le toca, según día de corte. Con meses sin intereses, la compra se reparte en N cargos mensuales. **Solo se lleva "cuánto debo pagar y cuándo"**: sin intereses ni pagos mínimos, porque el pago es siempre total (totalero).

**Cómo cuenta una compra con TDC (decidido):** la compra cuenta en el **presupuesto del concepto** en la fecha de compra y en el **total de gastos** del periodo, pero **no en el gasto en efectivo**. Ejemplo: gasolina 1,100 en efectivo + 700 con TDC a media quincena = 1,800 de gasolina en total, 1,100 en efectivo, y 700 que se suman a la deuda de la tarjeta. El **pago de la tarjeta** es un movimiento aparte que reduce el efectivo del periodo en que se paga, sin contarse como gasto nuevo.

Cada deuda muestra **total, pagado, restante** y una **gráfica de avance** hasta liquidar.

### 5.6 Ahorros

- Plan con nombre, **meta opcional** (Japón: 130,000) y fecha objetivo opcional.
- Aportación ideal y frecuencia. **Al crearlo aparece automáticamente** como concepto en la sección "Ahorros" de la tabla.
- Movimientos de **aporte** y de **retiro** (el ahorro puede bajar).
- **Aportar es una transferencia, no un gasto doble**: si ahorro 10,000 de mis 50,000, salen del disponible del periodo y entran al saldo de ese ahorro. Lo mismo al pagar una deuda con dinero de un ahorro: baja el ahorro y baja la deuda, sin tocar el efectivo del periodo.
- Un ahorro marcado como forma de pago (5.2) se descuenta directamente al usarlo en un gasto.
- Gráfica por plan: saldo en el tiempo contra la meta; indicador de "meta alcanzada".

### 5.7 Grupo familiar

Lo que pasa al crear un grupo o unirse a uno:

| En el grupo familiar | En mi espacio personal |
|---|---|
| Aparece el ingreso **"Aportación de Emmanuel"**, con el tope que yo definí (por ejemplo 7,500 por quincena). Se crea solo, no se puede borrar desde el grupo. | Aparece el gasto **"Aportación a Familia"** con el mismo tope. |
| Aparecen mis formas de pago compartidas: "Efectivo (Emmanuel)", "TDC Stori (Emmanuel)". | Mis formas de pago siguen siendo mías. |
| Un gasto del hogar de 100 pagado con "Efectivo (Emmanuel)" suma al real de la familia **y** al real de mi aportación. | Ese mismo 100 aparece como movimiento **reflejado** (solo lectura) en "Aportación a Familia". |
| Un gasto pagado con "TDC Stori (Emmanuel)" suma al real de la familia, **pero no cuenta como aportación**. | Se suma a la deuda de mi TDC Stori, en un concepto tipo "Gastos de familia con TDC". |

Reglas:

- **Solo el efectivo cuenta para la aportación topada.** El real de "Aportación de Emmanuel" = suma de movimientos del grupo pagados con su efectivo. Si pasa el tope, alerta (como en tu Excel: presupuesto 3,000, real 7,940).
- **[Supuesto]** También se puede registrar una aportación directa ("le di 2,000 a mamá para el súper"), que suma a la aportación sin ser un gasto específico.
- **Los reflejos** se crean en el servidor cuando se guarda el movimiento familiar, con referencia al movimiento original. Si se edita o borra el original, se actualiza o borra el reflejo. El reflejo no muestra nada del grupo que yo no pueda ver ya.
- **Varios grupos**: una persona puede pertenecer a más de un grupo (por ejemplo, el tuyo y uno que armen tus hermanas). Cada grupo tiene su propia aportación y su propio tope. La UI muestra un selector de espacio.
- **Roles**: cada miembro edita y borra solo sus propios movimientos; el dueño del grupo puede editar y borrar todo.
- **Salir de un grupo**: sus movimientos se conservan como historial; su aportación se desactiva y sus formas de pago compartidas dejan de aparecer para movimientos nuevos.
- **Privacidad**: los miembros ven del grupo sus movimientos, deudas, ahorros, aportaciones y formas de pago compartidas. Nadie ve el espacio personal de otro.

### 5.8 Registro de movimientos

El módulo que hace funcionar todo. Formulario corto, pensado para el celular:

- **Fecha** (por defecto hoy), **concepto** (buscador con los conceptos del espacio, agrupados por ingresos, gastos, deudas, ahorros), **monto**, **forma de pago**, descripción y notas opcionales.
- Si la forma de pago es **TDC**: opción "a meses" (N mensualidades).
- Si es una **compra a plazos en efectivo**: número de pagos o monto por pago, frecuencia y fecha del primer pago. Esto crea la deuda (5.5).
- Cuando toca pagar, se registra un movimiento eligiendo el concepto de esa deuda.
- **Reembolsos y devoluciones**: tipo de movimiento "reembolso" ligado a un concepto (y opcionalmente al movimiento original). Resta del real de ese concepto y regresa el dinero a la forma de pago usada (si fue TDC, baja la deuda de la tarjeta).
- Se guarda **quién lo registró** (útil en el grupo).
- Lista de movimientos con filtros por periodo, concepto, forma de pago y persona.

### 5.9 Motor de frecuencias (pieza interna clave)

Una sola representación de frecuencia para ingresos, gastos, deudas y ahorros. Propuesta (se guarda como JSON validado con zod):

- `dias_del_mes`: lista de días, ej. `[15, 30]`; "fin de mes" como valor especial.
- `cada_n_meses`: cada 2 meses, en meses pares o impares (bimestral), cada 12 (anual), con día.
- `semanal`: día de la semana.
- `variable`: sin fecha; el presupuesto se asigna a mano por periodo o se deja en 0.

Con eso, una función pura calcula **en qué periodos cae cada concepto y con qué monto vigente**. Esta función tiene que tener pruebas unitarias, porque de ella depende toda la tabla.

**[Supuesto]** Si un día no existe en el mes (31 en febrero), se usa el último día del mes.

---

## 6. Pantalla principal: presupuesto vs. real

Una tabla por espacio, con columnas por periodo (quincena o mes) y, en cada periodo, **Presupuesto | Real | diferencia**:

```
                      Q1 dic          Q2 dic          Q1 ene
                   Pres.  Real     Pres.  Real     Pres.  Real
INGRESOS
  Saldo anterior     ...   ...      (calculado)
  Salario         14,218 14,218   14,218    —
  ...
  Total disponible
GASTOS FIJOS
  Luz                330   311   ⚠ si real > tope
  ...
  Subtotal
HOGAR / OCIO / ...
DEUDAS            (pagos programados vs. pagados)
AHORROS           (aporte ideal vs. aportado)
──────────────────────────────────────────────
Total gastado | Gastado en efectivo | Sobrante
```

- **Presupuesto** se llena solo con el motor de frecuencias y los topes vigentes.
- **Real** se llena solo con los movimientos.
- Celdas con color: dentro del tope, cerca, excedido. Alertas fijas arriba de la tabla.
- Clic en una celda real → lista de movimientos que la forman.
- En celular la tabla completa no cabe: se muestra un periodo a la vez con tarjetas por categoría (ver 6.1).
- Resúmenes debajo: avance de deudas, avance de ahorros, gasto por tarjeta en el periodo (lo que en tu Excel es "Total gastos Emma Stori").

---

### 6.1 Diseño mobile-first y responsive

La app se diseña **primero para celular**, después se amplía para tablet y escritorio. Los estilos base en SASS son los del celular y se agregan `@media (min-width: ...)` hacia arriba con un mixin, nunca al revés.

**Puntos de quiebre [Supuesto]:** celular < 640 px, tablet 640–1023 px, escritorio ≥ 1024 px. Se definen una sola vez en `styles/abstracts/_breakpoints.scss`.

| | Celular | Tablet | Escritorio |
|---|---|---|---|
| Navegación | Barra inferior: Resumen, Movimientos, **+**, Deudas y ahorros, Más | Barra lateral compacta (íconos) | Barra lateral con texto |
| Registrar movimiento | Botón **+** central siempre visible; el formulario abre como hoja inferior (*bottom sheet*) a pantalla casi completa | Modal centrado | Modal centrado |
| Tabla presupuesto vs. real | Un periodo a la vez, tarjetas por categoría, flechas o *swipe* para cambiar de periodo | 2 o 3 periodos, primera columna fija | Varios periodos, encabezados y primera columna fijos |
| Selector de espacio | En el encabezado (ver abajo) | Igual | Arriba de la barra lateral |

**Selector de espacio (decidido):**

- El encabezado muestra el nombre del espacio actual ("Personal", "Familia") con un ícono de flecha. Al tocarlo se abre una hoja inferior con la lista: **Personal** primero y después cada grupo, más "Crear grupo" al final.
- El espacio va en la URL (`/e/<spaceId>/...`), así que cada vista se puede guardar o compartir entre miembros y el botón "atrás" funciona.
- La app recuerda el último espacio usado (cookie) y entra directo ahí.
- Cada espacio tiene un color de acento distinto en el encabezado, para que de un vistazo sepas si estás registrando en lo personal o en la familia. Es el error más probable con dos espacios parecidos.

**Otras reglas:**

- Áreas táctiles de al menos 44 × 44 px.
- Campo de monto con `inputmode="decimal"` para que salga el teclado numérico.
- Fecha por defecto hoy; concepto con buscador y los más usados arriba.
- Nada depende de *hover*; todo lo que se ve al pasar el mouse en escritorio tiene un equivalente táctil.
- Probar en un celular real desde la fase 0, no solo con el simulador del navegador.

---

## 7. Entidades y esquema preliminar

Montos siempre en **centavos como enteros** (`amount_cents`), nunca decimales. Fechas como texto ISO `YYYY-MM-DD` en zona `America/Mexico_City`. IDs como texto (UUID o similar). Todas las tablas con `created_at`/`updated_at`.

### Auth y acceso

| Tabla | Campos principales |
|---|---|
| `user`, `session`, `account`, `verification` | Las genera Better Auth. |
| `allowed_email` | `email`, `added_by`, `created_at` |
| `invitation` | `id`, `space_id`, `token_hash`, `created_by`, `expires_at`, `used_by`, `used_at` |

### Espacios

| Tabla | Campos principales |
|---|---|
| `space` | `id`, `name`, `type` (personal / familiar), `period_type` (quincenal / mensual), `owner_id` |
| `space_member` | `space_id`, `user_id`, `role` (owner / member), `contribution_cap_cents`, `contribution_schedule`, `joined_at`, `active` |

### Presupuesto

Propongo **unificar ingresos, gastos, deudas, ahorros y aportaciones en una sola tabla de "partidas"**, porque todos tienen nombre, categoría, monto con vigencia y frecuencia. Lo que cambia se guarda en tablas de detalle.

| Tabla | Campos principales |
|---|---|
| `category` | `id`, `space_id`, `name`, `section` (ingreso / gasto / deuda / ahorro), `is_default`, `sort`, `archived` |
| `budget_line` (partida) | `id`, `space_id`, `category_id`, `name`, `kind` (ingreso / gasto / deuda / ahorro / aportacion), `schedule` (JSON), `status` (activa / inactiva), `system_key` (para las que crea el sistema, como la aportación), `linked_member_id` |
| `budget_line_amount` | `budget_line_id`, `amount_cents`, `effective_from` |
| `debt` | `budget_line_id`, `creditor`, `total_cents`, `ideal_payment_cents`, `start_date`, `origin` (préstamo / plazos / tdc) |
| `saving_goal` | `budget_line_id`, `target_cents` (opcional), `target_date` (opcional) |
| `period_override` | `budget_line_id`, `period_key`, `amount_cents` (para partidas variables o ajustes de un solo periodo) |

### Dinero real

| Tabla | Campos principales |
|---|---|
| `payment_method` | `id`, `owner_user_id` (opcional), `space_id`, `name`, `type` (efectivo / tdc / ahorro), `saving_line_id` (si es ahorro), `cut_day`, `due_day`, `credit_limit_cents`, `ideal_cap_cents`, `shared`, `archived` |
| `movement` | `id`, `space_id`, `date`, `budget_line_id`, `amount_cents`, `type` (ingreso / gasto / reembolso / pago_deuda / aporte_ahorro / retiro_ahorro / pago_tarjeta / aportacion), `payment_method_id`, `description`, `notes`, `created_by`, `source_movement_id` (si es reflejo), `refund_of_id` (si es reembolso) |
| `installment_plan` | `id`, `movement_id`, `count`, `amount_per_cents`, `schedule`, `first_date` |
| `installment` | `plan_id`, `number`, `due_date`, `amount_cents`, `paid_movement_id` |

Notas:

- **No se guardan totales.** Saldo anterior, subtotales, avance de deuda, saldo de ahorro y deuda de TDC se calculan. Si después hay problemas de rendimiento (no creo, con el volumen de una familia), se agrega caché.
- Las alertas viven solo dentro de la app (sin correo ni push, costo cero) y **[Supuesto]** se calculan al vuelo, sin tabla, en la primera versión.
- **[Supuesto]** Para que un ahorro sea forma de pago, al marcar la opción se crea un `payment_method` tipo ahorro ligado al plan. Alternativa: mostrar los ahorros marcados directamente en el selector sin crear fila. Se decide al construirlo.

---

## 8. Estructura de carpetas sugerida

```
finanzas/
├─ astro.config.mjs          # output: 'server', adapter Netlify, integración React
├─ drizzle.config.ts
├─ drizzle/                  # migraciones SQL generadas (van al repo)
├─ public/
├─ src/
│  ├─ middleware.ts          # sesión + protección de rutas
│  ├─ env.d.ts               # tipos de Astro.locals (user, session)
│  ├─ pages/
│  │  ├─ index.astro         # landing / redirección
│  │  ├─ login.astro
│  │  ├─ invitacion/[token].astro
│  │  ├─ e/[spaceId]/        # todo lo de un espacio (personal o familiar)
│  │  │  ├─ index.astro      # tabla presupuesto vs. real
│  │  │  ├─ movimientos.astro
│  │  │  ├─ ingresos.astro
│  │  │  ├─ gastos.astro
│  │  │  ├─ deudas.astro
│  │  │  ├─ ahorros.astro
│  │  │  └─ ajustes.astro    # formas de pago, categorías, miembros
│  │  └─ api/
│  │     ├─ auth/[...all].ts # handler de Better Auth
│  │     └─ spaces/[spaceId]/
│  │        ├─ movements/index.ts, [id].ts
│  │        ├─ budget-lines/index.ts, [id].ts
│  │        ├─ payment-methods/...
│  │        └─ invitations/...
│  ├─ features/              # UI por dominio (islas React + componentes Astro)
│  │  ├─ budget-table/
│  │  ├─ movements/
│  │  ├─ income/
│  │  ├─ debts/
│  │  ├─ savings/
│  │  └─ family/
│  ├─ components/            # UI genérica: Button, Modal, Field, MoneyInput...
│  ├─ layouts/
│  ├─ server/                # solo corre en servidor, nunca se importa en islas
│  │  ├─ db/
│  │  │  ├─ client.ts        # conexión libSQL + drizzle
│  │  │  ├─ schema/          # un archivo por módulo
│  │  │  └─ seed.ts
│  │  ├─ auth.ts             # configuración de Better Auth
│  │  ├─ permissions.ts      # requireMember, requireOwner
│  │  └─ services/           # lógica de negocio: movements.ts, family.ts...
│  ├─ lib/                   # funciones puras, compartibles con el cliente
│  │  ├─ money.ts            # centavos <-> texto, formato MXN
│  │  ├─ dates.ts            # zona horaria, periodos
│  │  ├─ schedule.ts         # motor de frecuencias
│  │  └─ validation/         # esquemas zod compartidos (cliente y servidor)
│  └─ styles/
│     ├─ abstracts/          # _variables.scss, _mixins.scss, _functions.scss
│     ├─ base/               # _reset.scss, _typography.scss
│     └─ global.scss
└─ tests/                    # pruebas de lib/ y services/
```

Reglas de capas: **páginas y endpoints → services → db**. Los endpoints solo validan entrada (zod), llaman al servicio y responden. Los servicios validan permisos y tienen la lógica. `lib/` no conoce la base ni la sesión.

---

## 9. Librerías probables

| Necesidad | Librería | Por qué |
|---|---|---|
| ORM y migraciones | `drizzle-orm`, `drizzle-kit`, `@libsql/client` | Sección 2. |
| Auth | `better-auth` (+ su adaptador Drizzle) | Sección 4. |
| Validación | `zod` | Mismos esquemas en formularios y en endpoints. |
| Fechas | `date-fns` + `@date-fns/tz` | Ligera, funcional, maneja zona horaria. |
| Gráficas | `recharts` (o `chart.js` si quieres algo más ligero) | Avance de deudas y ahorros. |
| Componentes accesibles sin estilos | `react-aria-components` o Radix Primitives | Dan comportamiento (modales, selects, combobox) **sin CSS**, tú lo estilizas con SASS. Encaja con no usar librerías de estilos. |
| Formularios | `react-hook-form` (opcional) | Solo si los formularios crecen; al inicio puede bastar con estado simple. |
| IDs | `nanoid` o `crypto.randomUUID()` | |
| Estilos | `sass` | |
| Pruebas | `vitest` | Prioridad: motor de frecuencias, cálculo de periodos, reglas del grupo familiar. |
| Calidad | `eslint`, `prettier`, TypeScript en modo `strict` | |

---

## 10. Buenas prácticas desde el día uno

- **Dinero en centavos enteros**; formatear solo al mostrar (`Intl.NumberFormat('es-MX', { currency: 'MXN' })`).
- **Fechas sin hora** para movimientos y una sola zona horaria definida.
- **Toda escritura en el servidor** valida sesión, membresía del espacio y datos con zod. Nunca confiar en el `spaceId` que manda el cliente sin validarlo.
- **Operaciones que tocan varias tablas en transacción** (movimiento + reflejo, compra a plazos + pagos programados).
- **Borrado suave** (`archived`/`status`) en todo lo que tenga historial; borrado duro solo con confirmación.
- **Secretos solo en variables de entorno** (Google client secret, token de Turso, secreto de Better Auth). `.env` en `.gitignore` y un `.env.example` en el repo.
- **Migraciones versionadas** y respaldo de la base antes de cada migración en producción (Turso permite respaldos/branches; verificar en su plan gratis).
- **Pruebas en la lógica**, no necesariamente en la UI al principio.
- **Mobile first** en estilos: base para celular y `min-width` hacia arriba (6.1). El registro de movimientos se va a usar sobre todo en el celular.

---

## 11. Decisiones tomadas (antes preguntas abiertas)

Resueltas con Luis el 4 de diciembre de 2026:

| # | Tema | Decisión |
|---|---|---|
| 1 | Gastos con TDC | Cuentan en el presupuesto del concepto y en el total de gastos, no en el gasto en efectivo. El pago de la tarjeta reduce el efectivo sin ser un gasto nuevo (5.5). |
| 2 | Cuentas bancarias | No se llevan. Efectivo es una sola bolsa por persona. |
| 3 | Intereses y mínimos de TDC | No se registran. Solo cuánto se debe pagar y cuándo, incluyendo MSI. |
| 4 | Varios grupos | Sí, una persona puede estar en varios grupos. |
| 5 | Salir de un grupo | Se conserva el historial; se desactiva la aportación y se quitan sus formas de pago. |
| 6 | Roles | Cada quien edita lo suyo; el dueño puede todo. |
| 7 | Reembolsos | Sí, como tipo de movimiento "reembolso" (5.8). |
| 8 | Transferencias internas | Aportar a un ahorro o pagar una deuda con un ahorro es transferencia, sin contar doble. Además, los ahorros se pueden usar como forma de pago (5.2, 5.6). |
| 9 | Compras a plazos | Cada pago se presupuesta en el periodo en que cae. |
| 10 | Exportar | Sí, exportar a CSV/Excel por periodo. |
| 11 | Migrar el Excel | No. Se empieza desde cero y no habrá importación. |
| 12 | Notificaciones | Solo dentro de la app. Costo cero. |

### Decididos después (a criterio de buenas prácticas)

| # | Tema | Decisión |
|---|---|---|
| 13 | Reembolso parcial de una compra a MSI | El reembolso baja el **saldo pendiente** de ese plan de MSI y las mensualidades que faltan se **recalculan en partes iguales** (pendiente − reembolso, entre las mensualidades restantes). Las mensualidades ya pagadas no se tocan. Si el reembolso cubre todo lo pendiente, se cancelan las mensualidades restantes y lo que sobre queda como saldo a favor de la tarjeta. En el presupuesto, el reembolso resta al concepto en el periodo en que se recibe. Esto se acerca a lo que hacen los bancos y es fácil de entender. |
| 14 | Selector de espacio en celular | Nombre del espacio en el encabezado que abre una hoja inferior con Personal y los grupos; espacio en la URL; último espacio recordado; color de acento por espacio (6.1). |

---

## 12. Plan de desarrollo por fases

Cada fase termina con algo usable y desplegado.

**Fase 0. Cimientos**
Repositorio, Astro + React + SASS, adapter de Netlify, Drizzle + Turso (local y producción), Better Auth con Google, lista de correos permitidos, middleware, espacio personal creado al registrarse, layout base y sistema de estilos (variables, tipografía, componentes básicos). Deploy en `*.netlify.app`. Navegación responsive (barra inferior en celular, lateral en tablet/escritorio) y mixins de *breakpoints* desde el inicio.

**Fase 1. Lo personal mínimo**
Formas de pago, categorías y conceptos con plantillas, ingresos con montos con vigencia, motor de frecuencias con pruebas, registro y lista de movimientos simples.

**Fase 2. La tabla**
Presupuesto vs. real por periodo, saldo anterior calculado, totales, colores y alertas de tope, detalle de cada celda. Vista móvil por periodo.

**Fase 3. Deudas, TDC y ahorros**
Préstamos con pagos libres, compras a plazos en efectivo con pagos programados, TDC con corte, fecha de pago y meses sin intereses, planes de ahorro con aportes, retiros y uso como forma de pago, transferencias internas, reembolsos, gráficas de avance.

**Fase 4. Grupo familiar**
Crear grupo (una persona puede estar en varios), selector de espacio, invitaciones por enlace, aportación topada (ingreso en el grupo y gasto en lo personal), formas de pago compartidas, reflejo de movimientos, permisos por rol (cada quien lo suyo, el dueño todo), salida de un grupo, pruebas de privacidad (que un miembro no pueda leer el espacio personal de otro ni manipulando la URL).

**Fase 5. Pulido**
Exportar a CSV/Excel por periodo, PWA instalable (sin notificaciones push), mejoras de accesibilidad y rendimiento, respaldos. **No habrá importación desde Excel.**

**[Supuesto]** El esquema de espacios se crea desde la fase 0 aunque el grupo llegue en la fase 4, para no tener que rehacer nada.

---

## Fuentes verificadas

- [Astro DB (docs v6): deprecado en 6.5, recomienda Drizzle o Kysely](https://v6.docs.astro.build/en/guides/astro-db/)
- [Goodbye Studio, Hello DB (Astro, 2024)](https://astro.build/blog/goodbye-astro-studio/)
- [Astro 6 en Netlify (marzo 2026)](https://www.netlify.com/changelog/2026-03-10-astro-6/)
- [Adapter @astrojs/netlify](https://docs.astro.build/en/guides/integrations-guide/netlify/)
- [Better Auth: adaptador Drizzle](https://better-auth.com/docs/adapters/drizzle)
- [Turso + Astro](https://docs.astro.build/en/guides/backend/turso/)
