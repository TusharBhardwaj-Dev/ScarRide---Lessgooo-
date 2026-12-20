import { Controller, Get, Inject, Module, type DynamicModule } from '@nestjs/common';
import {
  CAPABILITIES,
  resolveCapability,
  type Flags,
  type Region,
  type Runtime,
} from '@scarride/config';
import { API_ENV, MAP_PLATFORM, MapsController } from './maps/maps.controller.js';
import type { MapPlatformService } from './maps/map-platform.service.js';
import { CABS, CabsController, TICKETS } from './cabs/cabs.controller.js';
import type { CabService } from './cabs/cab.service.js';
import type { TicketService } from './tickets/ticket.service.js';
import { GoogleStandInController } from './routing/google-standin.controller.js';
import { ALERTS, AlertsController, MEET } from './alerts/alerts.controller.js';
import type { AlertService } from './alerts/alerts.service.js';
import type { MeetService } from './alerts/meet.service.js';
import { RAIL, RailController } from './rail/rail.controller.js';
import type { RailService } from './rail/rail.service.js';
import { ROUTING, RoutingController } from './routing/routing.controller.js';
import type { RoutingService } from './routing/routing.service.js';
import { REGIONS, TRANSIT, TransitController } from './transit/transit.controller.js';
import type { TransitService } from './transit/transit.service.js';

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

export interface Services {
  maps: MapPlatformService;
  routing: RoutingService;
  transit: TransitService;
  cabs: CabService;
  tickets: TicketService;
  rail: RailService;
  alerts: AlertService;
  meet: MeetService;
}

@Module({})
export class AppModule {
  static register(
    runtime: Runtime,
    flags: Flags,
    regions: Region[],
    env: Record<string, string | undefined>,
    services: Services,
  ): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        MetaController,
        MapsController,
        RoutingController,
        TransitController,
        CabsController,
        RailController,
        AlertsController,
        ...(runtime.deployEnv === 'test' ? [GoogleStandInController] : []),
      ],
      providers: [
        { provide: RUNTIME, useValue: runtime },
        { provide: FLAGS, useValue: flags },
        { provide: MAP_PLATFORM, useValue: services.maps },
        { provide: ROUTING, useValue: services.routing },
        { provide: TRANSIT, useValue: services.transit },
        { provide: CABS, useValue: services.cabs },
        { provide: TICKETS, useValue: services.tickets },
        { provide: RAIL, useValue: services.rail },
        { provide: ALERTS, useValue: services.alerts },
        { provide: MEET, useValue: services.meet },
        { provide: REGIONS, useValue: regions },
        { provide: API_ENV, useValue: env },
      ],
    };
  }
}
