import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

/**
 * What admins and organizations change while the server runs. A folder on disk
 * (SCARRIDE_STATE_DIR), or only memory when none is set. It holds no personal data: flags,
 * the audit log, and the schedules organizations publish. One API process writes it.
 */
export class StateStore {
  private readonly memory = new Map<string, string>();
  constructor(private readonly dir?: string) {
    if (dir) mkdirSync(dir, { recursive: true });
  }

  get lasting() {
    return !!this.dir;
  }

  private text(file: string): string | undefined {
    if (!this.dir) return this.memory.get(file);
    const path = join(this.dir, file);
    return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
  }

  read<T>(name: string, empty: T): T {
    const s = this.text(`${name}.json`);
    return s === undefined ? empty : (JSON.parse(s) as T);
  }

  /** Written beside the old file and then swapped, so a crash never leaves half a file. */
  write(name: string, value: unknown) {
    const s = JSON.stringify(value, null, 2);
    if (!this.dir) {
      this.memory.set(`${name}.json`, s);
      return;
    }
    const path = join(this.dir, `${name}.json`);
    writeFileSync(`${path}.new`, s, { mode: 0o600 });
    renameSync(`${path}.new`, path);
  }

  lines<T>(name: string): T[] {
    return (this.text(`${name}.jsonl`) ?? '')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as T);
  }
  append(name: string, value: unknown) {
    const file = `${name}.jsonl`;
    const line = `${JSON.stringify(value)}\n`;
    if (this.dir) appendFileSync(join(this.dir, file), line, { mode: 0o600 });
    else this.memory.set(file, (this.memory.get(file) ?? '') + line);
  }
}
