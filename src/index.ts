#!/usr/bin/env node
import { parseArgs, type ParseArgsConfig } from "node:util";
import { json } from "node:stream/consumers";
import {
  PayC,
  PayCPst,
  PayCError,
  operations,
  validate,
  type Operation,
  type WaitOptions,
} from "@payc/sdk";

const args = process.argv.slice(2);
const pst = args[0] === "pst";
if (pst) args.shift();
const perfil = pst ? "pst" : "comercio";
const env = pst ? "PAYC_PST_APP_TOKEN" : "PAYC_APP_TOKEN";
const catalog = operations.filter((o) => o.perfil === perfil);
function fail(message: string): never {
  throw new PayCError("VALIDACION", message);
}
function flag(key: string) {
  return key
    .replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())
    .replace(/[_[]/g, "-")
    .replace("]", "");
}
function help(list: Operation[]) {
  console.log(
    "Uso: payc " +
      (pst ? "pst " : "") +
      "<grupo> <acción> [opciones]\nCredencial: " +
      env,
  );
  for (const op of list) {
    console.log("\n" + op.command + "  " + op.summary);
    console.log(
      "  " +
        Object.keys(op.fields)
          .map((k) =>
            op.required.includes(k)
              ? "--" + flag(k) + " VALOR"
              : "[--" + flag(k) + " VALOR]",
          )
          .join(" "),
    );
    if (op.id === "obtenerEstado")
      console.log("  --esperar hasta que el pago salga de PENDING");
    if (op.id === "estadoSolicitudAnulacion")
      console.log("  Usar --uuid o --solicitud-id");
    if (op.id === "obtenerPagoEpac")
      console.log("  Usar --pago-id o --referencia");
    if (op.fields.colegium_id)
      console.log(
        "  Indicar --colegium-id o --commerce-code salvo consulta por --pago-id",
      );
    if (op.confirm) console.log("  --confirmar  " + op.confirm);
  }
  console.log(
    "\n--json  Salida compacta   --stdin  Objeto JSON con campos de la API   --timeout SEGUNDOS",
  );
  if (!pst) console.log("Integradores: payc pst --help");
}
async function main() {
  const [group, verb, ...rest] = args;
  if (!args.length || args.includes("--help") || args.includes("-h")) {
    const list = catalog.filter(
      (o) =>
        (!group || group.startsWith("-") || o.group === group) &&
        (!verb || verb.startsWith("-") || o.command === group + " " + verb),
    );
    if (!list.length) fail("Comando desconocido.");
    return help(list);
  }
  const op = catalog.find((o) => o.command === group + " " + verb);
  if (!op) return fail("Comando desconocido. Usá payc --help.");
  const options: NonNullable<ParseArgsConfig["options"]> = {
    json: { type: "boolean" },
    stdin: { type: "boolean" },
    timeout: { type: "string" },
  };
  if (op.confirm) options.confirmar = { type: "boolean" };
  if (op.id === "obtenerEstado") options.esperar = { type: "boolean" };
  for (const key of Object.keys(op.fields))
    options[flag(key)] = { type: "string" };
  const parsed = (() => {
    try {
      return parseArgs({ args: rest, options, tokens: true, strict: true });
    } catch {
      return fail("Opciones inválidas. Consultá --help.");
    }
  })();
  const names = parsed.tokens
    .filter((t) => t.kind === "option")
    .map((t) => t.name);
  if (new Set(names).size !== names.length) fail("Opción duplicada.");
  const v = parsed.values;
  let input: Record<string, unknown> = {};
  if (v.stdin) {
    if (process.stdin.isTTY) fail("Se requiere JSON por stdin.");
    const data = await json(process.stdin).catch(() => fail("JSON inválido."));
    if (!data || Array.isArray(data) || typeof data !== "object")
      return fail("Se requiere un objeto JSON.");
    input = data as Record<string, unknown>;
  }
  for (const [key, field] of Object.entries(op.fields)) {
    const raw = v[flag(key)];
    if (typeof raw !== "string") continue;
    if (Object.hasOwn(input, key)) fail("Campo duplicado: " + key);
    if (field.type === "integer" && !/^\d+$/.test(raw))
      fail("Entero inválido: " + key);
    input[key] =
      field.type === "integer" && key !== "orden_compra" ? Number(raw) : raw;
  }
  validate(op, input);
  if (op.confirm && !v.confirmar) {
    const id = String(input.uuid ?? input.referencia)
      .replace(/[^a-zA-Z0-9._-]/g, "?")
      .slice(0, 64);
    fail(
      op.confirm +
        " Identificador " +
        id +
        ". Revisá los datos y usá --confirmar.",
    );
  }
  const token = process.env[env];
  if (!token) return fail("Configurá " + env + ".");
  const client = pst
    ? new PayCPst({ token, perfil: "pst" })
    : new PayC({ token, perfil: "comercio" });
  const opts: WaitOptions = { esperar: !!v.esperar };
  if (v.timeout !== undefined) opts.timeoutMs = Number(v.timeout) * 1000;
  // Group and method come exclusively from the generated catalog.
  type Groups = Record<
    string,
    Record<
      string,
      (data: Record<string, unknown>, opts: WaitOptions) => Promise<unknown>
    >
  >;
  const result = await (client as unknown as Groups)[op.group][op.method](
    input,
    opts,
  );
  console.log(JSON.stringify(result, null, v.json ? 0 : 2));
}
main().catch((err) => {
  const e =
    err instanceof PayCError
      ? err
      : new PayCError("PROTOCOLO", "Error inesperado.");
  const info: Record<string, unknown> = {
    code: e.code,
    message: e.message,
    status: e.status,
  };
  if (e.data && typeof e.data === "object") {
    const data = e.data as Record<string, unknown>;
    info.data = Object.fromEntries(
      [
        "solicitud_id",
        "anulacion_id",
        "estado",
        "monto_solicitado",
        "monto_anulado",
      ]
        .filter((k) => Object.hasOwn(data, k))
        .map((k) => [k, data[k]]),
    );
  }
  console.error(
    args.includes("--json")
      ? JSON.stringify(info)
      : [
          e.message,
          e.status && "HTTP " + e.status,
          info.data && JSON.stringify(info.data),
        ]
          .filter(Boolean)
          .join(" "),
  );
  process.exitCode = {
    VALIDACION: 2,
    AUTENTICACION: 3,
    API: 4,
    TRANSPORTE: 5,
    PROTOCOLO: 5,
    CANCELADO: 5,
    ESPERA: 6,
  }[e.code];
});
