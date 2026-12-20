# Navbe Ghost: plataforma de simulaciones (plan por épicas)

## Contexto

Los agentes conversacionales cambian cada semana y nadie vuelve a probar las conversaciones a mano. Navbe Ghost será el lugar donde viven esas simulaciones: se escriben turno a turno, se corren en paralelo contra un ambiente, se ven como chat y se disparan desde la web, desde Claude o por horario. El diferencial es ese lugar único, no el análisis.

El repo está vacío (solo `LICENSE`). Se construye por rebanadas verticales, y la primera ya queda desplegada en Vercel.

**Decisiones tuyas:** dos apps Nest separadas (backend y MCP) · fallas deterministas básicas · separación por organización, proyecto y usuario · avisos por Eventos MCP en Claude Code · LangGraph como orquestador.

## Conflictos encontrados y cómo se resuelven

| # | Conflicto | Resolución |
|---|---|---|
| 1 | El input que pegaste (`args/kwargs`, servicios vacíos) es la traza de una función, no un body HTTP. En tu repo anterior el body real no lleva `kwargs` y el retailer viaja dentro de un header cifrado. | La petición se configura libre (método, URL, headers, body JSON con variables). Hay que confirmar el body con un `curl` real. |
| 2 | Ese header cifrado se calcula por petición; una variable de ambiente es un valor fijo. | MVP: guardar el token ya generado como secreto del ambiente. **Por confirmar:** si tu backend rechaza tokens viejos, hará falta un paso de firma. |
| 3 | El agente probado ejecuta acciones reales (mueve negociaciones, registra intención de compra). Simular en paralelo ensucia su CRM, y un teléfono aleatorio puede ser de alguien real. | Ambientes marcados como `producción` piden confirmación al correr. El generador de teléfono usa un prefijo fijo que tú defines. |
| 4 | Memoria por prueba: un `customer_id` fijo arrastra memoria entre corridas; uno nuevo por turno la pierde. | Se genera **una vez por corrida** y se repite en todos sus turnos. También admite valor fijo para probar clientes recurrentes. |
| 5 | Las funciones de Vercel duran máximo 300 s en Hobby (800 s en Pro). Una conversación de 40 turnos no cabe. | Checkpoint por turno. Al acercarse al límite, la corrida se vuelve a encolar y sigue donde quedó. |
| 6 | LangGraph no reparte trabajo entre funciones ni es una cola. | Vercel Queues reparte (un mensaje por corrida); LangGraph lleva cada conversación. |
| 7 | Queues entrega "al menos una vez": un reintento podría repetir un turno y duplicar acciones reales. | El turno se marca `sending` antes del HTTP. Si al reanudar sigue en `sending`, la corrida termina en `error`; nunca se reenvía. |
| 8 | Calendarización: los Cron Jobs de Vercel ya son legado, y en Hobby corren una vez al día. | Vercel Schedules, creados en runtime. En Hobby: mínimo cada 15 min, con 15 min de margen y 5.000 ejecuciones al mes. |
| 9 | Claude.ai y la app de escritorio no reciben push de un conector MCP. | Los Eventos MCP funcionan **solo en Claude Code de terminal**, v2.1.345 o superior, con variable de entorno y agregando el servidor con `claude mcp add` (no como conector de claude.ai). Es beta. |
| 10 | Los Skills por MCP exigen protocolo 2026-07-28 y SDK v2. Los wrappers de Nest para MCP pueden ir atrás. | SDK oficial v2 (`createMcpHandler`) montado directo en un controlador Nest, sin wrapper. |
| 11 | Dos apps Nest duplicarían lógica. | Toda la lógica vive en `packages/core`; `api` y `mcp` son capas delgadas que no se llaman entre sí. |
| 12 | Peticiones a URLs arbitrarias desde el servidor (SSRF) y credenciales de terceros guardadas. | Bloqueo de IPs privadas, sin seguir redirecciones. Secretos con AES-256-GCM, ocultos en API, MCP y registros. |
| 13 | La landing promete "open source, corre en tu máquina", pero Vercel no alcanza un agente en tu `localhost`. | La cola tiene un modo local en proceso, útil también para desarrollo. El empaquetado self-host queda en backlog. |
| 14 | React Flow para una secuencia lineal aporta poco si se guarda como grafo. | Se usa como editor visual, pero los turnos se guardan como **lista ordenada**. Las ramas llegan después. |

**Aislamiento:** nada de nombres, código ni datos del producto anterior. Se escribe desde cero. Tu ejemplo trae nombre y teléfono que parecen reales, así que no entra al repo: los ejemplos usan un agente ficticio de venta de autos, igual que la landing.

## Arquitectura

```
Un proyecto de Vercel (Services) en app.navbeai.com
  /            → apps/web   Next.js 16
  /api/*       → apps/api   NestJS 12: REST, Better Auth, encola corridas
  /mcp         → apps/mcp   NestJS 12: herramientas, UI, skills, eventos
  (privado)    → worker     consumidor de Queues que ejecuta LangGraph
packages/core  → esquema Drizzle, contratos zod, plantillas, verificaciones, runner
packages/ui    → tokens, GhostSprite, RunChat (los comparten web y la UI dentro de Claude)
Postgres (Neon, desde el Marketplace de Vercel)
```

Un solo dominio evita CORS y simplifica cookies y OAuth. Monorepo con pnpm workspaces, sin Turborepo por ahora.

**Runner con LangGraph** (`@langchain/langgraph` 1.8, `PostgresSaver`, `thread_id = run.id`):

```
START → sendTurn → checkTurn → ¿quedan turnos y no hubo error ni cancelación? → sendTurn | finish → END
```

- Un único grafo en bucle que recorre la lista, no uno compilado por simulación.
- `interruptAfter: ["checkTurn"]`: el worker reanuda turno por turno y revisa tiempo restante y cancelación.
- `recursionLimit` explícito según la cantidad de turnos. Las tablas de checkpoint se crean en la migración, no en runtime.
- Un lease en `run` impide que dos workers tomen la misma corrida. `maxConcurrency` de la cola limita el paralelismo global.

**Datos:** tablas de Better Auth (usuario, organización, miembro, OAuth) más:

- `project` → organización
- `environment` → variables, secretos cifrados, `is_production`
- `agent` → método, URL, headers, body, ruta del texto de respuesta, timeout
- `simulation` → agente, `turns[]`, variables generadas
- `run` → copia de la simulación, ambiente, `batch_id`, variables resueltas, estado, origen
- `run_turn` → petición, respuesta, latencia, verificaciones; única por (`run_id`, `idx`)
- `schedule` → simulaciones, ambiente, cron, zona horaria

Toda consulta de `core` recibe el usuario y valida su membresía en la organización del proyecto.

**Plantillas:** `{{env.X}}`, `{{run.customer_id}}`, `{{turn.text}}`, `{{turn.quoted}}` (mensaje anterior citado, o `null`). Se sustituye sobre el JSON ya parseado, nunca sobre texto, para que unas comillas en un mensaje no rompan el body.

**Verificaciones:**
- Siempre: HTTP 2xx, sin timeout, texto no vacío.
- Opcionales por turno: texto contiene / no contiene, campo existe, campo igual a, lista contiene (ej. `flag` = `buy`, o `tool_executions[*].tool` contiene `retrieve_products`).
- Una verificación fallida marca `failed` y la conversación sigue. Un error técnico marca `error` y la detiene.

## Diseño

Fuente: `../navbe-ai-orchestrator-web-page`. Usar los tokens `.gh` de `app/ghost.css`, **no** los verdes de `globals.css`, que son del producto anterior.

- Fondo `#060709`, degradado `#5b7cfa → #7ec3e6`, éxito `#58c08a`, falla `#e39a74`. Chakra Petch y JetBrains Mono (`app/fonts.ts`).
- Reutilizar de `app/components/GhostGame.tsx`: `GhostSprite`, `PatienceBar`, la consola de chat (`duel`, `bubble`, `chip`) y los carriles (`lanes`).
- **Corrida** = consola de duelo: burbujas, chips de verificación, fantasma con ánimo según el resultado y barra segmentada de turnos pasados.
- **Lote** = carriles en vivo, uno por simulación. **Monitoreo** = marcador, historial y filtros.
- Dentro de la app bajan estrellas, inclinación 3D y animación: es una herramienta de uso diario. Interfaz en español.

## Épicas

### E0. Esqueleto desplegado
Monorepo, tres servicios, Postgres, migraciones, login con GitHub, organizaciones.
- **Primero, una prueba técnica:** Services, Nest 12 y un trigger de Queues en el mismo proyecto. Las piezas están documentadas por separado, no he visto las tres juntas. Plan B: consumidor como route handler en `apps/web` (caso documentado). Plan C: tres proyectos de Vercel.
- Registro limitado con `ALLOWED_EMAILS` hasta tener cuotas de uso.
- **Listo cuando:** en producción entro, creo organización y proyecto, `/api/health` responde, `/mcp` devuelve 401 y un mensaje de prueba pasa por la cola.

### E1. Primera simulación de punta a punta
Ambientes con variables y secretos, agente HTTP con botón "Probar petición", simulación en formulario simple, ejecución con LangGraph y chat en vivo (polling de 1 s).
- Incluye `demo-agent`, un vendedor de autos ficticio basado en reglas, para probar sin depender de nadie.
- **Listo cuando:** una conversación de 3 turnos corre en Vercel contra el demo y contra tu agente real, con el mismo `customer_id` en los 3.

### E2. Editor visual, verificaciones y paralelo
Editor React Flow (nodos de turno, inspector, reordenar), verificaciones por turno, lotes con repeticiones, cancelar, vista de carriles e historial.
- **Listo cuando:** 20 corridas en paralelo terminan, cada una con su propio `customer_id`, y una falla sembrada aparece en el turno exacto.

### E3. MCP para Claude
- **OAuth:** Better Auth con `@better-auth/mcp` y `@better-auth/cimd`, más registro dinámico como respaldo. Callback `https://claude.ai/api/mcp/auth_callback` y loopback con cualquier puerto para Claude Code.
- **Herramientas:** `list_projects`, `list_simulations`, `get_simulation`, `save_simulation`, `list_environments` (sin secretos), `run_simulations` (responde de inmediato con el lote), `list_runs`, `get_run`, `cancel_run`.
- **Mini frontend en Claude (MCP App):** `show_run` muestra el chat y los carriles en vivo, con botón para repetir, reutilizando `packages/ui`.
- **Skills servidos por el MCP:** `crear-simulacion` e `investigar-falla`.
- **Listo cuando:** desde claude.ai conecto, pido "corre mis simulaciones en staging" y veo el chat dentro de la conversación.

### E4. Avisos a Claude Code
Eventos `run.failed` y `batch.finished` con `EventsExtension`, filtrables por proyecto y simulación. Entrega por poll con cursor en Postgres: no mantiene conexiones abiertas en serverless.
- El evento lleva solo IDs, nombre, turno y verificación fallida. Nunca el texto del agente, que podría traer instrucciones maliciosas para Claude.
- Validar primero que Claude Code acepta entrega por poll; su documentación no dice qué modos usa. Alternativa: webhook firmado.
- **Listo cuando:** con Claude Code suscrito en la terminal, una corrida fallida hace que Claude la investigue solo.

### E5. Calendarización
Horarios por conjunto de simulaciones y ambiente, con zona horaria, pausar y "correr ahora". Vercel Schedules publica en la cola existente. Herramientas MCP `save_schedule` y `list_schedules`.
- **Listo cuando:** una corrida programada se ejecuta sola y su falla llega por E4.

### Después, no ahora
Ramas en el flujo · fantasmas aleatorios con LLM, persona y seed (nodo nuevo en el mismo grafo) · juez LLM · avisos con Claude cerrado (disparador API de tareas programadas), Slack o correo · Langfuse y LangSmith · self-host empaquetado · cuotas y registro abierto · directorio de conectores de Claude.

## Archivos clave

- `vercel.json`: servicios, rewrites, triggers de cola
- `packages/core/src/`: `schema.ts`, `template.ts`, `checks.ts`, `http.ts` (SSRF y ocultamiento), `runner.ts`, `queue.ts`
- `apps/api/src/auth.ts`, `apps/mcp/src/mcp.controller.ts`
- `apps/web/app/(app)/[org]/[project]/…`, `packages/ui/src/{GhostSprite,RunChat}.tsx`

## Verificación

- **Pruebas automáticas (`node:test`, pocas):** plantillas con comillas y tipos, verificaciones, bloqueo de IPs privadas, aislamiento entre organizaciones, y runner contra `demo-agent` con tres casos: reanudar tras un corte sin reenviar, mensaje duplicado y cancelación.
- **Por épica:** recorrido en el navegador en local y en el preview de Vercel, más su criterio "Listo cuando".
- **MCP:** MCP Inspector para OAuth; luego claude.ai y Claude Code reales.

## Lo que necesito de ti

1. Crear la OAuth App de GitHub y cargar sus credenciales en Vercel.
2. Autorizar Neon en el Marketplace y el subdominio `app.navbeai.com`.
3. Un `curl` real de tu agente (sin el token) y saber si ese token caduca, antes de cerrar E1.
4. Confirmar tu plan de Vercel: no pude verlo, y define duración y frecuencia de horarios.

Al aprobar empiezo por E0, con la prueba técnica. Paro al cerrar cada épica para que la revises, y pido confirmación antes de crear recursos o desplegar.
