// Only preloaded by subprocess tests. Never send credentials outside the loopback server.
const send = globalThis.fetch;
globalThis.fetch = (url, init) => {
  const target = new URL(url);
  if (target.origin !== "https://app.cpagos.cl")
    throw Error("Unexpected API origin");
  return send(
    "http://127.0.0.1:" + process.env.TEST_PORT + target.pathname,
    init,
  );
};
