---
name: crear-simulacion
description: Diseña y guarda una simulación de conversación en Navbe Ghost a partir de un caso (flujo de compra, queja, pregunta fuera de alcance). Úsala cuando el usuario quiera probar cómo responde su agente conversacional, crear un test o correrlo varias veces.
---

# Crear una simulación

1. `list_projects` y elige el proyecto (pregunta si hay más de uno). `list_environments` para el ambiente; si es de producción, pide confirmación antes de correr.
2. Convierte el caso en turnos del cliente, en el orden en que los diría una persona real. Frases cortas, sin datos personales reales.
3. Añade `checks` solo donde haya algo verificable:
   - `contains` / `not_contains`: texto en la respuesta ("familiar", "no puedo ayudarte").
   - `field_exists` / `field_equals`: campo del JSON de la respuesta, con `path` (`flag`, `tool_executions[0].tool`).
   - `list_contains`: valor dentro de una lista (`tool_executions[*].tool` contiene `agendar_visita`).
   Un turno sin riesgo no necesita checks: ya se verifican HTTP 2xx y respuesta no vacía.
4. `save_simulation` (con `id` para actualizar una existente; reemplaza todos los turnos).
5. Para correr: `run_simulations` con `repetitions` (1–20; varias repeticiones revelan fallas intermitentes). Cada corrida usa su propio `customer_id`. Luego `get_batch` hasta que no quede `queued` ni `running`, y `show_run` con una corrida para enseñar el chat.

No inventes verificaciones: si no sabes qué debería responder el agente, pregúntalo.
