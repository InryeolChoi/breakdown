import {type TravelApi} from './api-types';
import {httpApi} from './http-api';
import {mockApi} from './mock-api';

// Chosen when the bundle is built; there is no runtime fallback from one to the other.
//   NEXT_PUBLIC_TRAVEL_API=http  the V2 Spring API through `/api`
//   NEXT_PUBLIC_TRAVEL_API=mock  the browser simulation (development, scene previews, mock-only tests)
// Unset, development builds use the mock and production builds use the real API.
const configured = process.env.NEXT_PUBLIC_TRAVEL_API;
const mode = configured ?? (process.env.NODE_ENV === 'production' ? 'http' : 'mock');
if (mode !== 'http' && mode !== 'mock') throw new Error(`NEXT_PUBLIC_TRAVEL_API must be "http" or "mock", not "${mode}"`);

export const travelApi: TravelApi = mode === 'http' ? httpApi : mockApi;
export * from './api-types';
