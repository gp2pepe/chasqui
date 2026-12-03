# Roadmap y Mejoras Pendientes — Chasqui

Ideas y mejoras planificadas para futuras versiones:

## Autenticación (Auth)
- **Múltiples tipos de autenticación**: agregar soporte nativo en la pestaña *Auth* para distintos métodos (`Bearer Token`, `Basic Auth`, `API Key` por header o query param, `OAuth 2.0`, etc.), manteniendo compatibilidad con variables de entorno (`{{...}}`) y secretos del Vault (`{{secret:...}}`).

## Pruebas de carga (Benchmark / Load Test)
- **Estado por pestaña / request en la sesión**: guardar la configuración y los resultados de las pruebas de carga indexados por `request.id` durante la sesión (de forma similar a `responsesByReqId`), para conservar las métricas al cambiar entre pestañas.
