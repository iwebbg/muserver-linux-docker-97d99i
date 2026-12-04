export function nativePostgres(): Promise<{
  connection: { host: string; port: number; user: string; database: string };
  close(): Promise<void>;
}>;
