# Auditoría del flujo público de reservas

Fecha de auditoría inicial: 25 de octubre de 2026  
Última auditoría de seguimiento: 25 de octubre de 2026  
Última actualización técnica de esta auditoría: 29 de noviembre de 2026<br>
Alcance: recorrido público para seleccionar un campo, elegir horario, ingresar datos, subir comprobante Yape y consultar “Mis reservas”.  
Fuera de alcance: panel administrativo.

## Resultado general

La auditoría de seguimiento volvió a probar el recorrido público en local, las rutas `/` y `/admin`, los caminos de datos y comprobante, el cambio de identidad con “No soy [nombre]” y todas las verificaciones automáticas disponibles. La reserva nueva puede avanzar hasta la pantalla de comprobante sin errores bloqueantes.

Se corrigió un caso de una ruta secundaria: el estado vacío podía aparecer junto al error cuando fallaba la consulta remota de “Mis reservas” (H-08). También se corrigió durante esta revisión la opción “Ya reservé antes” (H-07), que no funcionaba correctamente sin comprobante.

La prueba final de creación y subida contra producción no se ejecutó porque habría creado una reserva real y subido un comprobante. Sí se verificó la carga pública de horarios desde Supabase en modo lectura.

La actualización técnica del 29 de noviembre confirmó con el código y los checks enfocados que los bloques libres aislados pueden reservarse por 30 minutos. La prueba contra producción continúa fuera de alcance porque crearía una reserva y un comprobante reales.

## Lista de hallazgos

| ID | Prioridad | Estado | Hallazgo |
| --- | --- | --- | --- |
| H-01 | Media | Corregido — verificado en código y checks | Un bloque libre aislado entre bloques ocupados puede seleccionarse como reserva de 30 minutos; las secuencias conectadas siguen requiriendo al menos una hora. |
| H-02 | Media | Corregido — verificado | El navegador mostraba una advertencia por dos clientes de Supabase usando el mismo almacenamiento de sesión. |
| H-03 | Baja | Corregido — verificado | En el modo local, un intento sin comprobante podía dejar registrado el cliente aunque no se crease la reserva. |
| H-04 | Baja | Verificado — correcto en remoto | El modo local no muestra la etiqueta de comprobante pendiente en “Mis reservas” porque la reserva simulada no tiene `pagoEstado`; el flujo remoto sí la muestra. |
| H-05 | Baja | Mejora pendiente — chunks grandes | El build funciona, pero Vite sigue advirtiendo por chunks mayores de 500 KB, incluidos los módulos de exportación. |
| H-06 | Media | Corregido — verificado | “Mis reservas” mostraba “Aún no tienes reservas” mientras todavía esperaba la respuesta remota. |
| H-07 | Media | Corregido — verificado | “Ya reservé antes” dejaba el botón de búsqueda deshabilitado sin comprobante y en remoto no existía una búsqueda pública de cliente. |
| H-08 | Baja | Corregido — verificado | Si falla la consulta remota de “Mis reservas”, puede mostrarse también “Aún no tienes reservas” junto al mensaje de error. |
| H-09 | Baja | Verificado — sin hallazgo | El cambio mediante “No soy [nombre]” podría mezclar reservas o tokens entre el cliente anterior y el nuevo. |

## H-01 — Reservas de media hora aislada

Estado actual: corregido y verificado en código y checks.

La observación original confundía un bloque libre aislado con un bloque libre que forma parte de una secuencia. La regla vigente es intencional:

- Una secuencia de bloques libres requiere una duración mínima de una hora.
- Un bloque libre sin vecino libre inmediato antes ni después puede reservarse por `0.5` horas.
- Una selección aislada de 30 minutos no se amplía mientras sus vecinos sigan ocupados.
- Los bordes de apertura y cierre también pueden reservarse por media hora cuando el vecino fuera del horario no existe.

En el ejemplo de 3:00–3:30 ocupado, 3:30–4:00 libre y 4:00–4:30 ocupado, el bloque de 3:30–4:00 debe aparecer como `Libre` y el botón debe poder seleccionarse. Al seleccionarlo, la reserva comienza con `0.5` horas y muestra el precio proporcional.

La implementación usa `esBloqueAislado` en [reservas.ts](../src/reservas.ts#L45-L52) y calcula la duración mínima dinámica en [SelectorHorario.tsx](../src/components/cliente/SelectorHorario.tsx#L102-L104). La selección aplica esa duración en [SelectorHorario.tsx](../src/components/cliente/SelectorHorario.tsx#L164-L173).

### Evidencia

- [reservas.check.ts](../src/reservas.check.ts#L52-L77) cubre media hora válida, bloques aislados en apertura, cierre y entre dos bloques ocupados, además de secuencias que deben mantener una hora mínima.
- [simulacionClienteReservas.check.ts](../src/simulacionClienteReservas.check.ts#L191-L203) verifica una agenda con un bloque aislado entre bloques ocupados.
- `npm run check`, `npm run check:simulacion`, `npm run check:horarios-media` y `npm run check:ui` pasan.

La auditoría anterior queda corregida: H-01 ya no es un pendiente funcional. La prueba de creación y subida contra producción sigue fuera de alcance porque crearía una reserva y un comprobante reales.

## H-02 — Advertencia por dos clientes de Supabase

Estado actual: corregido y verificado en la aplicación conectada.

### Resumen sencillo

La aplicación crea dos clientes internos para comunicarse con Supabase:

- `supabase`: cliente general, preparado para operaciones que pueden usar sesión.
- `supabasePublic`: cliente de la vista pública, usado para consultar horarios y otras operaciones públicas sin reutilizar una sesión del panel administrativo.

La separación tiene una intención correcta: la vista pública no debería reutilizar una sesión administrativa guardada en el navegador. La advertencia aparece porque ambos clientes se crean dentro del mismo navegador y Supabase detecta que utilizan la misma identificación predeterminada para su almacenamiento de autenticación.

Esto no significa que se estén creando dos reservas, que se esté exponiendo la `service_role` ni que el usuario esté siendo cobrado dos veces.

El navegador mostró esta advertencia durante la carga pública de horarios:

```text
Multiple GoTrueClient instances detected in the same browser context.
```

No impidió cargar horarios en la prueba conectada y no produjo un error visible para el usuario. Es una advertencia de mantenimiento, pero conviene corregirla porque dos clientes de autenticación compartiendo el mismo almacenamiento pueden provocar comportamientos inesperados si ambos intentan leer, renovar o borrar una sesión al mismo tiempo.

### Cómo comprobarlo

1. Iniciar la aplicación con las variables de Supabase configuradas.
2. Abrir la reserva pública.
3. Abrir las herramientas del navegador con `F12`.
4. Entrar a la pestaña `Console`.
5. Elegir un campo y cargar los horarios.
6. Buscar una advertencia que empiece por `Multiple GoTrueClient instances detected`.

La carga de horarios debe seguir funcionando. El objetivo de esta prueba es confirmar la advertencia, no una falla de la reserva.

### Impacto real

En el flujo público actual, el impacto observado es bajo:

- Los horarios cargan correctamente.
- No se duplican solicitudes de reserva por esta advertencia.
- No se usa `service_role` en el frontend.
- La advertencia no bloquea la subida del comprobante.

El riesgo sería mayor si el panel administrativo y la vista pública compartieran sesión en la misma pestaña o si ambos clientes intentaran actualizar el token de acceso simultáneamente.

### Corrección recomendada

Dar a `supabasePublic` una clave de almacenamiento de autenticación distinta, o evitar crear el cliente general cuando solo se está ejecutando la vista pública. La corrección debe conservar estas condiciones:

- La vista pública no debe reutilizar una sesión del panel administrativo.
- El frontend nunca debe recibir `SUPABASE_SERVICE_ROLE_KEY`.
- Las consultas públicas de horarios deben seguir usando el cliente público.
- La advertencia debe desaparecer de la consola.

No se recomienda eliminar el cliente público ni usar el cliente administrativo para todo, porque eso mezclaría responsabilidades de sesión.

### Corrección aplicada

Se asignó al cliente público una clave de almacenamiento propia:

```ts
storageKey: 'supabase-public-auth'
```

El cliente público mantiene `persistSession: false`, `autoRefreshToken: false` y `detectSessionInUrl: false`, por lo que no reutiliza la sesión del panel administrativo.

Verificación realizada:

- `npm run check:supabase` pasó.
- La aplicación conectada cargó horarios desde Supabase.
- La consola del navegador quedó sin la advertencia `Multiple GoTrueClient instances detected`.

Archivo relacionado: [supabase.ts](../src/supabase.ts#L39-L50).

## H-03 — Cliente persistido en modo local tras un intento incompleto

Estado actual: corregido y verificado.

Antes de la corrección, en el modo local, al ingresar un alias y celular válidos pero intentar continuar sin comprobante, el cliente podía quedar registrado antes de que la validación del comprobante detuviera la reserva.

Esto no creó una reserva, pero puede afectar pruebas posteriores porque el sistema reconoce ese celular como cliente existente. Debe revisarse si el modo local debe imitar exactamente el orden del flujo remoto.

Archivo relacionado: [DatosReserva.tsx](../src/components/cliente/DatosReserva.tsx#L200-L234).

### Corrección aplicada

- El botón final permanece deshabilitado mientras no exista un comprobante seleccionado.
- El texto del botón indica `Selecciona tu comprobante` cuando falta la imagen.
- `crearYReservar` valida el comprobante antes de llamar a `createClient`.
- La validación dentro de `reservar` se mantiene como segunda barrera para cualquier llamada programática.

Así, un intento sin imagen no registra el cliente ni crea la reserva, incluso si se intenta evadir la interfaz.

## H-04 — Etiqueta de comprobante pendiente en “Mis reservas”

Estado actual: verificado correctamente con una reserva remota pendiente.

La ruta remota contempla el estado `pagoEstado` para mostrar que el comprobante está pendiente de verificación. La reserva simulada del modo local no incluye ese campo, por lo que la etiqueta no apareció durante esa prueba.

La captura de la prueba remota confirma que la tarjeta muestra correctamente `Esperando verificación` cuando el comprobante está pendiente. No se requiere cambio de código para este hallazgo.

Archivo relacionado: [MisReservas.tsx](../src/components/cliente/MisReservas.tsx).

## H-05 — Tamaño de los archivos generados

Estado actual: la aplicación administrativa se carga por separado, pero queda una mejora de optimización de chunks.

### Causa

La aplicación administrativa y sus exportadores generan chunks separados de la entrada pública. La carga administrativa ya no se incluye completa en el flujo normal de reservas, pero el build todavía contiene archivos grandes.

### Corrección aplicada

- `AdminApp` se carga de forma diferida mediante `React.lazy` y `Suspense` según la ruta.
- La entrada pública y la aplicación administrativa se generan como chunks separados.
- La ruta pública ya no descarga el bundle administrativo completo.
- Se dejó una pantalla breve de `Cargando…` mientras se descarga el código de la ruta elegida.

### Verificación

`npm run build`, `npm run typecheck`, `npm run lint`, `npm run check`, `npm run check:ui` y las comprobaciones de componentes y flujo terminan correctamente.

### Mejora pendiente

En la verificación del 29 de noviembre, Vite generó aproximadamente estos chunks minificados:

```text
main       548.13 KB
xlsx       870.03 KB
exceljs    939.98 KB
```

Vite mantiene la advertencia para chunks mayores de 500 KB. La mejora pendiente es cargar los exportadores bajo demanda, dividirlos o reemplazarlos; aumentar el límite de advertencia sin reducir el tamaño no sería una optimización real.

Archivo relacionado: [main.tsx](../src/main.tsx).

## H-06 — Mensaje de “sin reservas” mostrado durante la carga

Estado actual: corregido y verificado.

### Causa

La aplicación sí tenía el estado `cargandoMias`, pero ese estado no se enviaba al componente `MisReservas`. Mientras `obtener_mis_reservas_publicas` esperaba la respuesta de Supabase, la lista todavía estaba vacía y el componente interpretaba esa lista como una respuesta final sin reservas.

Por eso el usuario podía ver durante unos instantes:

```text
Aún no tienes reservas
```

aunque todavía no había terminado la consulta.

### Corrección aplicada

- `App` pasa `cargandoMias` a `MisReservas`.
- Mientras la consulta está activa se muestra `Cargando tus reservas…`.
- El mensaje `Aún no tienes reservas` solo aparece después de que la consulta termina y devuelve una lista vacía.
- La consulta y el indicador usan `aria-busy` y `role="status"` para comunicar el estado de carga.

### Sobre la lentitud percibida

Este mensaje prematuro no era causado directamente por el build. La pantalla espera la llamada remota `obtener_mis_reservas_publicas`, por lo que la duración depende de la red y de la respuesta de Supabase.

El build mantiene una advertencia únicamente para el chunk administrativo de XLSX, de aproximadamente 871 KB sin comprimir y 323 KB comprimido. El chunk inicial público ronda 226 KB sin comprimir y 70 KB comprimido; el XLSX pertenece al balance administrativo y no se descarga al consultar las reservas públicas.

Archivo relacionado: [App.tsx](../src/App.tsx) y [MisReservas.tsx](../src/components/cliente/MisReservas.tsx).

## H-07 — “Ya reservé antes” no permite buscar correctamente

Estado actual: corregido y verificado.

### Qué se observaba

En el paso “Tus datos”, al pulsar “Ya reservé antes”, la pantalla cambia a “¡Hola de nuevo!”, pero el botón `Buscar mi nombre` aparece deshabilitado mientras no haya un comprobante seleccionado. Buscar un cliente existente no debería exigir subir una captura de Yape.

Además, en producción `App.buscarCliente` devolvía siempre `null` cuando Supabase estaba configurado. Por tanto, el flujo remoto no podía encontrar al cliente por celular.

### Corrección aplicada

- Se eliminó el botón “Ya reservé antes” y toda la pantalla de búsqueda asociada.
- Se eliminaron los estados, callbacks y funciones `findClient` y `buscarPorCelular`.
- El paso “Tus datos” ahora conserva un único recorrido: nombre, celular, comprobante y reserva.
- Después de una reserva exitosa, el navegador sigue recordando automáticamente al cliente mediante `guardarYo`; no se eliminó esa comodidad.
- Se mantuvo “Mis reservas” como la forma segura de consultar reservas anteriores mediante tokens.

### Verificación

Las aserciones de interfaz confirman que no existen “Ya reservé antes”, “Es mi primera vez”, “Buscar mi nombre”, `findClient` ni `setEncontrado`. También pasaron `npm run check:ui` y `npm run typecheck`.

Archivos relacionados: [DatosReserva.tsx](../src/components/cliente/DatosReserva.tsx), [App.tsx](../src/App.tsx) y [almacen.ts](../src/almacen.ts).

## H-08 — Error remoto acompañado por estado vacío

Estado actual: corregido y verificado.

### Qué puede ocurrir

Antes de la corrección, cuando `leerMisReservasRemotas` fallaba, `App` guardaba el mensaje global `No pudimos cargar tus reservas…` y terminaba `cargandoMias`. Como `mias` seguía vacío, `MisReservas` entraba en su rama normal y podía mostrar además `Aún no tienes reservas`.

Esto mezcla dos estados distintos: “la consulta falló” y “la consulta terminó correctamente sin resultados”. El usuario puede interpretar que no tiene reservas aunque el problema sea de red o de Supabase.

### Cómo reproducirlo de forma segura

1. Tener una reserva remota guardada en el navegador para que exista al menos un token.
2. Abrir “Mis reservas”.
3. Interrumpir la red o usar temporalmente una URL de Supabase inválida en un entorno de prueba.
4. Observar el mensaje de conexión y comprobar si también aparece `Aún no tienes reservas`.

### Corrección aplicada

- `App` ahora mantiene `errorMias` separado del error de carga de horarios.
- `MisReservas` recibe `errorCarga` y `onRetry`.
- Mientras existe un error remoto, la pantalla muestra únicamente el mensaje de conexión y `Reintentar`.
- `Aún no tienes reservas` solo se muestra después de una respuesta exitosa con una lista vacía.

Así se evita que una falla de red o de Supabase se interprete como que el usuario no tiene reservas.

### Verificación

Las aserciones de UI confirman la separación entre `cargando`, `errorCarga` y el estado vacío. También pasaron el tipado y el lint del proyecto.

Archivos relacionados: [App.tsx](../src/App.tsx) y [MisReservas.tsx](../src/components/cliente/MisReservas.tsx).

## H-09 — Cambio de identidad mediante “No soy [nombre]”

Estado actual: verificado, sin hallazgo.

### Qué se verificó

El flujo debe quitar la identidad recordada antes de permitir ingresar el nuevo nombre y celular. Después, “Mis reservas” debe filtrar por el celular nuevo y los tokens públicos deben seguir asociados al celular de cada cliente.

### Prueba local realizada

- Se prepararon dos reservas ficticias futuras: una para `Ana Prueba` (`955555551`) y otra para `Bruno Prueba` (`955555552`).
- “Mis reservas” mostró a Ana únicamente su reserva de Campo 1; la reserva de Bruno no apareció.
- En el paso de datos apareció `¿Todo bien, Ana Prueba?` y el botón `No soy Ana Prueba`.
- Al pulsarlo, desapareció la identidad recordada, apareció el formulario vacío y se pudieron ingresar `Bruno Prueba` y `955555552`.
- La prueba directa de almacenamiento confirmó que `deCliente` devuelve solo las reservas del celular consultado y que `leerTokensReservas` devuelve solo los tokens asociados a ese celular.

No se creó una segunda reserva persistente desde la interfaz porque la prueba no necesitaba subir un comprobante. La separación de reservas y tokens se verificó con las funciones reales de almacenamiento y con datos locales aislados.

### Resultado

No se mezclan las reservas de Ana con las de Bruno al cambiar de identidad. Tampoco se reutilizan los tokens del cliente anterior.

Archivos relacionados: [DatosReserva.tsx](../src/components/cliente/DatosReserva.tsx), [App.tsx](../src/App.tsx), [almacen.ts](../src/almacen.ts) y [reservas.ts](../src/reservas.ts).

## Evidencia de la auditoría

Pasaron las verificaciones de tipos, lint, build, reservas, escenarios, horarios de media hora, validación de clientes, tokens, estados, pagos, Supabase, bloqueo de acciones, interfaz y componentes.

En la auditoría de seguimiento pasaron `npm run typecheck`, `npm run lint`, `npm run build` y todos los scripts `check:*` disponibles: reservas, interfaz, componentes, escenarios, horarios, administración, validación, tokens, control de clientes, Supabase, balance, estado, pagos, alarmas, eventos, balance demo, TypeScript y bloqueo de acciones.

En la verificación técnica del 29 de noviembre también pasaron `npm run check`, `npm run check:simulacion`, `npm run check:horarios-media` y `npm run check:ui`. El build terminó con código 0 y conserva únicamente la advertencia de chunks grandes documentada en H-05.

La revisión técnica actual confirmó en código y checks que el bloque aislado de 3:30–4:00 puede seleccionarse por 30 minutos cuando sus vecinos están ocupados. No se repitió la creación y subida contra producción para no crear datos reales.

## Orden de trabajo sugerido

1. Mantener H-02 corregido y verificarlo después de cada despliegue del frontend.
2. Mantener H-03 y H-04 corregidos y verificados.
3. Mantener H-07 corregido y verificado.
4. Mantener H-08 corregido y verificado.
5. Mantener H-09 verificado y sin mezcla de identidades.
6. Mantener H-06 corregido y verificado.
7. Atender la optimización de chunks de H-05 como mejora de rendimiento posterior.
