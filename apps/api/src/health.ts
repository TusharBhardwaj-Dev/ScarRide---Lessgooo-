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
    /** Real questions for the place search, which needs many seconds for its first after a rest. */
    private readonly questions: string[] = [],
  ) {}

  /** Asks them one by one, with patience, so that no visitor is the one who waits. */
  async wake(): Promise<number> {
    let answered = 0;
    for (const url of this.questions) {
      const ok = await this.ask(url, { signal: AbortSignal.timeout(60_000) }).then(
        async (r) => {
          await r.arrayBuffer();
          return r.ok;
        },
        () => false,
      );
      if (ok) answered++;
    }
    return answered;
  }

  /** Once now and then every few minutes, until the process ends. */
  keepAwake(everyMs = 5 * 60_000): void {
    let busy = false;
    const run = async () => {
      if (busy) return;
      busy = true;
      await this.wake();
      busy = false;
    };
    void run();
    setInterval(() => void run(), everyMs).unref();
  }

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
