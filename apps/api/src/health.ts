export interface EngineState {
  name: string;
  ok: boolean;
  ms: number;
}

/** Whether the engines we plan with answer at all. For the admin console, not for visitors. */
export class EngineHealth {
  constructor(
    private readonly engines: { name: string; url: string }[],
    private readonly ask: typeof fetch = fetch,
  ) {}

  check(): Promise<EngineState[]> {
    return Promise.all(
      this.engines.map(async ({ name, url }) => {
        const from = Date.now();
        // Any answer below 500 counts: the process is up and serving.
        const ok = await this.ask(url, { signal: AbortSignal.timeout(3000) }).then(
          async (r) => {
            await r.body?.cancel();
            return r.status < 500;
          },
          () => false,
        );
        return { name, ok, ms: Date.now() - from };
      }),
    );
  }
}
