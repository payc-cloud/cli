import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { operations } from "@payc/sdk";
const requests = [];
let response;
const server = createServer(async (req, res) => {
  requests.push({
    url: req.url,
    method: req.method,
    auth: req.headers.authorization,
    type: req.headers["content-type"],
    body: await text(req),
  });
  res.writeHead(response.status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(response.body));
});
before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
});
after(() => server.close());
function cli(args, input) {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      ["--import", "./redirect.mjs", "dist/index.js", ...args, "--json"],
      {
        env: {
          TEST_PORT: String(server.address().port),
          PAYC_APP_TOKEN: "secret",
          PAYC_PST_APP_TOKEN: "secret-pst",
        },
      },
      (err, stdout, stderr) =>
        resolve({ code: err?.code ?? 0, stdout, stderr }),
    );
    child.stdin.end(input);
  });
}
const link = {
  buy_order: 345,
  amount: 500,
  session_id: "a+b 1",
  returnUrl: "https://shop.example/ok?a=1&b=2",
};
const fields = {
  ...link,
  uuid: "abc",
  nombre: "María Paz",
  page: 2,
  fecha: "2026-12-01",
  referencia: "r-1",
  fecha_cargo: "2026-11-28",
  monto: 700,
  orden_compra: "999999999999999999",
  anulacion_id: 52,
};
const results = {
  generarLink: {
    uuid: "abc",
    status: "Existent",
    redirect: "https://app.cpagos.cl/checkout",
  },
  obtenerEstado: { data: { estado: "REJECTED" }, detalle: "Rechazo" },
  actualizarDatosPago: { data: { uuid: "abc", nombre: "María Paz" } },
  listarPagos: { pagos: [] },
  listarAnulaciones: { pagos: [] },
  obtenerAnulacion: { pago: {} },
  obtenerPago: { pago: {} },
  listarAbonos: { abonos: [] },
  obtenerAbono: { abono: [] },
  solicitarAnulacion: {
    data: { estado: "PENDIENTE", solicitud_id: 42 },
    error: null,
  },
  estadoSolicitudAnulacion: {
    data: { estado: "APROBADA_PARCIAL", solicitud_id: 42 },
    error: null,
  },
  anularDirecto: {
    data: { estado: "EN_REVISION", anulacion_id: 52 },
    error: null,
  },
  estadoAnulacionDirecta: {
    data: { estado: "ANULADA", anulacion_id: 52 },
    error: null,
  },
  cobrarInscripcion: { data: { estado: "IN_REVIEW" }, error: null },
  obtenerCobro: { data: { estado: "AUTHORIZED" }, error: null },
  registrarPagoEpac: { data: { pago_id: 1 }, error: null },
  obtenerPagoEpac: { data: { pago_id: 1 }, error: null },
  inscribirTarjeta: { data: { estado: "PENDIENTE" }, error: null },
  obtenerInscripcion: { data: { estado: "ACTIVA" }, error: null },
  eliminarInscripcion: { data: { estado: "ELIMINADA" }, error: null },
};
for (const perfil of ["comercio", "pst"]) {
  const catalog = operations.filter((op) => op.perfil === perfil);
  test(perfil + " cobertura", () => {
    assert.equal(catalog.length, perfil === "pst" ? 11 : 18);
    assert.equal(new Set(catalog.map((o) => o.command)).size, catalog.length);
  });
  for (const op of catalog)
    test(perfil + " " + op.command, async () => {
      const input = Object.fromEntries(op.required.map((k) => [k, fields[k]]));
      if (op.fields.colegium_id) input.colegium_id = "001";
      if (op.id === "estadoSolicitudAnulacion") input.solicitud_id = 42;
      if (op.id === "obtenerPagoEpac") input.referencia = "r-1";
      if (op.id === "registrarPagoEpac") input["cargo[cuenta]"] = "00123";
      response = {
        status: op.statuses.includes(202) ? 202 : op.statuses[0],
        body: results[op.id],
      };
      const count = requests.length;
      const args = [
        ...(perfil === "pst" ? ["pst"] : []),
        ...op.command.split(" "),
        "--stdin",
        ...(op.confirm ? ["--confirmar"] : []),
      ];
      const out = await cli(args, JSON.stringify(input));
      assert.equal(out.code, 0, out.stderr);
      assert.deepEqual(JSON.parse(out.stdout), response.body);
      assert.equal(requests.length, count + 1);
      const req = requests.at(-1);
      assert.equal(
        req.auth,
        perfil === "pst" ? "Bearer secret-pst" : "Bearer secret",
      );
      assert.equal(
        req.method,
        op.path.includes("{") || op.id === "listarAbonos" ? "GET" : "POST",
      );
      assert.equal(
        req.url,
        op.path.replace(/{(\w+)}/g, (_, k) => input[k]),
      );
      if (req.method === "GET") assert.equal(req.body, "");
      else if (op.id === "actualizarDatosPago") {
        assert.equal(req.type, "application/json");
        assert.deepEqual(JSON.parse(req.body), input);
      } else {
        assert.match(req.type, /^application\/x-www-form-urlencoded/);
        assert.deepEqual(
          Object.fromEntries(new URLSearchParams(req.body)),
          Object.fromEntries(
            Object.entries(input).map(([k, v]) => [k, String(v)]),
          ),
        );
      }
    });
}
test("errores HTTP, de negocio y conflictos", async () => {
  for (const [status, body, code] of [
    [200, { error: "Acceso no autorizado" }, 3],
    [401, {}, 3],
    [200, { error: "Orden pagada" }, 4],
    [422, { error: "secret" }, 4],
    [409, { error: "secret", data: { solicitud_id: 10, email: "secret" } }, 4],
    [200, {}, 5],
  ]) {
    response = { status, body };
    const out = await cli([
      "anulaciones",
      "solicitar",
      "--uuid",
      "abc",
      "--amount",
      "23",
      "--confirmar",
    ]);
    assert.equal(out.code, code);
    assert.equal(out.stdout, "");
    assert.ok(!out.stderr.includes("secret"));
    if (status === 409)
      assert.equal(JSON.parse(out.stderr).data.solicitud_id, 10);
  }
});
test("rechaza entradas inválidas antes de enviar", async () => {
  const count = requests.length;
  for (const args of [
    "pagos estado --token secret",
    "pagos listar --page 0",
    "abonos obtener --fecha 2026-02-30",
    "anulaciones estado",
    "pst anulaciones ejecutar --uuid abc --amount 1",
    "cobros cobrar --uuid abc --monto 200 --orden-compra 23",
    "epac obtener --pago-id 2 --referencia ref",
    "pagos estado --uuid abc --uuid abc",
  ]) {
    const out = await cli(args.split(" "));
    assert.equal(out.code, 2, out.stderr);
    assert.ok(!out.stderr.includes("secret"));
  }
  assert.equal(requests.length, count);
});
test("tiempo máximo de espera", async () => {
  response = { status: 200, body: { data: { estado: "PENDING" } } };
  const out = await cli([
    "pagos",
    "estado",
    "--uuid",
    "abc",
    "--esperar",
    "--timeout",
    "0.1",
  ]);
  assert.equal(out.code, 6);
});
test("Servicios conserva la respuesta de pagosWebPay", async () => {
  response = {
    status: 200,
    body: {
      message: "Pago Creado",
      data: { uuid: "abc", token: "test", url: "https://example.com" },
    },
  };
  const out = await cli([
    "pst",
    "pagos",
    "crear-link",
    "--return-url",
    link.returnUrl,
    "--session-id",
    "abc",
    "--amount",
    "500",
    "--buy-order",
    "345",
    "--commerce-code",
    "123",
  ]);
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(JSON.parse(out.stdout), response.body);
});
