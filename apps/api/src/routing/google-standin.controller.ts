import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { encodePolyline, haversine, type LngLat } from '@scarride/geo-core';

/**
 * Test-only stand-in for Google's web services, registered only when
 * DEPLOY_ENV=test. Responses follow the documented shapes but the content is
 * made up (straight lines, invented names), and the adapters label it Demo.
 */
interface LatLng {
  latitude: number;
  longitude: number;
}
const toLngLat = (p?: { location?: { latLng?: LatLng } }): LngLat | null =>
  p?.location?.latLng ? [p.location.latLng.longitude, p.location.latLng.latitude] : null;

@Controller('test-fixtures/google')
export class GoogleStandInController {
  @Post('directions/v2::computeRoutes')
  @HttpCode(200)
  routes(@Body() body: Record<string, unknown>) {
    const pts = [body.origin, ...((body.intermediates as unknown[]) ?? []), body.destination]
      .map((p) => toLngLat(p as never))
      .filter((p): p is LngLat => !!p);
    let dist = 0;
    for (let i = 1; i < pts.length; i++)
      dist += haversine(pts[i - 1] as LngLat, pts[i] as LngLat) * 1.25;
    const speed = body.travelMode === 'WALK' ? 1.3 : 9;
    const route = (factor: number, label: string) => ({
      distanceMeters: Math.round(dist * factor),
      duration: `${Math.round((dist * factor) / speed)}s`,
      staticDuration: `${Math.round((dist * factor) / speed / 1.2)}s`,
      description: label,
      polyline: { encodedPolyline: encodePolyline(pts, 5) },
      legs: [
        {
          steps: [
            {
              distanceMeters: Math.round(dist),
              staticDuration: '60s',
              navigationInstruction: { instructions: 'Simulated step' },
            },
          ],
        },
      ],
    });
    const out = [route(1, 'Simulated route')];
    if (body.computeAlternativeRoutes) out.push(route(1.15, 'Simulated alternative'));
    return { routes: out };
  }

  @Post('v1/places::autocomplete')
  @HttpCode(200)
  autocomplete(
    @Body()
    body: {
      input?: string;
      locationRestriction?: { rectangle?: { low: LatLng; high: LatLng } };
    },
  ) {
    const r = body.locationRestriction?.rectangle;
    const lat = r ? (r.low.latitude + r.high.latitude) / 2 : 28.61;
    const lng = r ? (r.low.longitude + r.high.longitude) / 2 : 77.21;
    return {
      suggestions: [0, 1, 2].map((i) => ({
        placePrediction: {
          placeId: `sim:${(lng + i * 0.01).toFixed(5)},${(lat + i * 0.01).toFixed(5)}`,
          structuredFormat: {
            mainText: { text: `${body.input ?? ''} ${i + 1}` },
            secondaryText: { text: 'Simulated place' },
          },
        },
      })),
    };
  }

  @Get('v1/places/:id')
  details(@Param('id') id: string) {
    const [lng, lat] = id.replace(/^sim:/, '').split(',').map(Number);
    return {
      id,
      displayName: { text: 'Simulated place' },
      formattedAddress: 'Simulated address',
      location: { latitude: lat, longitude: lng },
    };
  }

  @Get('geocode/json')
  geocode(@Query('latlng') latlng: string) {
    return { results: [{ place_id: `sim:${latlng}`, formatted_address: 'Simulated address' }] };
  }
}
