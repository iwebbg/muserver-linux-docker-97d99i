const response = await fetch(`http://127.0.0.1:${process.env.DATA_PORT ?? 55960}/health`, {
  headers: { authorization: `Bearer ${process.env.AUTH_SHARED_SECRET ?? ""}` },
  signal: AbortSignal.timeout(2000),
});
process.exitCode = response.ok ? 0 : 1;
