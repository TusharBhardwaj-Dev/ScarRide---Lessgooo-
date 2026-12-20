import { Controller, Get, Inject, Module, type DynamicModule } from '@nestjs/common';
import {
  CAPABILITIES,
  resolveCapability,
  type AccuracyCheck,
  type Flags,
  type Region,
  type Runtime,
} from '@scarride/config';
import { ADMIN, AdminController } from './admin/admin.controller.js';
import type { AdminService } from './admin/admin.service.js';
import { ORGS, OrgController } from './orgs/org.controller.js';
import type { OrgService } from './orgs/org.service.js';
import { ACCURACY, HEALTH, PartnersController, USAGE } from './partners/partners.controller.js';
import { SandboxController } from './partners/sandbox.js';
import { FLAGS, RUNTIME } from './runtime.js';
import type { EngineHealth } from './health.js';
import type { UsageMeter } from './usage.js';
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
import type { PopularRoutes } from './transit/popular.js';
import { POPULAR, REGIONS, TRANSIT, TransitController } from './transit/transit.controller.js';
import type { TransitService } from './transit/transit.service.js';

@Controller()
export class MetaController {
  constructor(
    @Inject(RUNTIME) private readonly runtime: Runtime,
    @Inject(FLAGS) private readonly flags: Flags,
    @Inject(ADMIN) private readonly admin: AdminService,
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
    return {
      appMode: this.runtime.appMode,
      deployEnv: this.runtime.deployEnv,
      /** False while an admin has closed the demonstration. */
      open: this.admin.open,
      capabilities,
    };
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
  admin: AdminService;
  orgs: OrgService;
  usage: UsageMeter;
  health: EngineHealth;
  popular: PopularRoutes;
  accuracy: AccuracyCheck[];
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
        AdminController,
        OrgController,
        PartnersController,
        ...(runtime.deployEnv === 'production' ? [] : [SandboxController]),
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
        { provide: ADMIN, useValue: services.admin },
        { provide: ORGS, useValue: services.orgs },
        { provide: USAGE, useValue: services.usage },
        { provide: POPULAR, useValue: services.popular },
        { provide: HEALTH, useValue: services.health },
        { provide: ACCURACY, useValue: services.accuracy },
        { provide: REGIONS, useValue: regions },
        { provide: API_ENV, useValue: env },
      ],
    };
  }
}
