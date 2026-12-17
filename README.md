# @payc/cli

Terminal para la API PayC 3.2 en Node.js 22+. Configurar PAYC_APP_TOKEN para comercio o PAYC_PST_APP_TOKEN para integradores desde un gestor de secretos. El host es compartido. Verificar staging en el comercio antes de operar.

```sh
npm install -g @payc/cli
payc --help
payc pagos crear-link --amount 15000 --buy-order 10045 --session-id 10045-a \
  --return-url https://tienda.example/retorno --json
payc pagos estado --uuid "$UUID" --esperar --timeout 60 --json
payc pagos listar --page 1
payc anulaciones estado --solicitud-id 42
payc pst --help
payc pst anulaciones estado --anulacion-id 52
payc epac registrar --help
```

Cada comando admite --help. Usar --stdin para recibir un objeto JSON con los nombres de la API y evitar datos personales en el historial. Se pueden combinar flags y stdin sin repetir campos. Ejemplo de consulta con orden larga:

```sh
printf '%s' '{"uuid":"abc","orden_compra":"999999999999999999"}' | payc cobros obtener --stdin --json
```

Las anulaciones, cobros, bajas y registros EPAC requieren --confirmar. Revisar credencial, monto e identificador antes de agregarlo. El servidor decide el efecto según la credencial. **Un token PST puede anular directamente en el banco**, incluso si se asigna por error a PAYC_APP_TOKEN. En EN_REVISION o IN_REVIEW consultar el resultado sin reenviar el cargo o anulación.

Las respuestas de éxito van a stdout y los errores a stderr. --json produce JSON compacto en ambos canales. Las respuestas pueden contener datos privados. La salida 0 confirma que la llamada fue exitosa. Para acreditar un pago consultar pagos estado y verificar data.estado AUTHORIZED, la orden y el monto.

| Salida | Significado |
|---|---|
| 2 | Uso o configuración inválidos |
| 3 | Autenticación o permisos |
| 4 | Error de API, incluido conflicto 409 |
| 5 | Transporte, cancelación o respuesta inesperada |
| 6 | Espera del pago agotada |

## Desarrollo

Ejecutá `npm ci` y `npm test` con Node.js 22 o superior. Las pruebas ejecutan la CLI contra un servidor HTTP local con credenciales ficticias.

## Licencia

[MIT](LICENSE) © 2026 PayC.
