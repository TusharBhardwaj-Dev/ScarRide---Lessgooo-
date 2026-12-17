import { Controller, Get, Inject, Module, type DynamicModule } from '@nestjs/common';
import { CAPABILITIES, resolveCapability, type Flags, type Runtime } from '@scarride/config';

export const RUNTIME = Symbol('RUNTIME');
export const FLAGS = Symbol('FLAGS');

@Controller()
export class MetaController {
  constructor(
    @Inject(RUNTIME) private readonly runtime: Runtime,
    @Inject(FLAGS) private readonly flags: Flags,
  ) {}

  @Get('health')
  health() {
    return { status: 'ok' };
  }

  /** Effective mode of every capability, so clients never guess (ADR-004 §2). */
  @Get('v1/meta')
  meta() {
    const capabilities = Object.fromEntries(
      CAPABILITIES.map((c) => [c, resolveCapability(this.flags, c, this.runtime.appMode)]),
    );
    return { appMode: this.runtime.appMode, deployEnv: this.runtime.deployEnv, capabilities };
  }
}

@Module({})
export class AppModule {
  static register(runtime: Runtime, flags: Flags): DynamicModule {
    return {
      module: AppModule,
      controllers: [MetaController],
      providers: [
        { provide: RUNTIME, useValue: runtime },
        { provide: FLAGS, useValue: flags },
      ],
    };
  }
}
