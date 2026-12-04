// Provider registry. Adding a provider = one class + one entry here.

import { mockPosProvider } from "./mock.ts";
import {
  lightspeedProvider,
  shopifyProvider,
  toastProvider,
} from "./real.ts";
import { squareProvider } from "./square.ts";
import type { PosProvider, PosProviderId } from "./types.ts";

const PROVIDERS: Record<PosProviderId, PosProvider> = {
  mock: mockPosProvider,
  square: squareProvider,
  toast: toastProvider,
  shopify: shopifyProvider,
  lightspeed: lightspeedProvider,
};

export function getPosProvider(id: string): PosProvider | null {
  return PROVIDERS[id as PosProviderId] ?? null;
}

export function listPosProviders(): PosProvider[] {
  return Object.values(PROVIDERS);
}

export { mockPosProvider };
