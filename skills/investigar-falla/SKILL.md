---
name: investigar-falla
description: Investiga por qué falló una corrida o un lote de Navbe Ghost, encuentra el turno exacto y propone qué cambiar. Úsala cuando el usuario diga que un test falló, que el agente respondió mal o pida revisar resultados.
---

# Investigar una falla

1. Si no tienes la corrida: `list_runs` con `status: "failed"` (o `"error"`) del proyecto y toma la más reciente, o las del `batchId` que el usuario mencione.
2. `get_run`: ve el primer turno con `failures` o `error`. Esos turnos traen `request` y `response` crudos (con secretos ya ocultos).
3. Clasifica antes de opinar:
   - **HTTP no 2xx o `error`**: problema del agente o del ambiente (URL, token, timeout), no de la conversación.
   - **Respuesta vacía**: el agente respondió pero `replyPath` no apunta al texto; revisa el JSON de `response`.
   - **Check fallido**: ¿el agente respondió mal, o el check es demasiado estricto? Cita la respuesta real.
4. Si varias corridas del mismo lote fallan en el mismo turno es un fallo sistemático; si fallan turnos distintos o solo algunas, es intermitente. Compara 2 o 3 con `get_run`.
5. Muestra la evidencia con `show_run` y resume: turno, qué se esperaba, qué respondió, causa probable y el cambio sugerido (en el agente o en el check). Corrige un check con `save_simulation` solo si el usuario lo aprueba.
