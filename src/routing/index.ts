import { ValhallaProvider } from './valhalla';
import type { RoutingProvider } from './provider';

let provider: RoutingProvider | null = null;

/** The active routing provider. Replace here to switch engines. */
export function getRoutingProvider(): RoutingProvider {
  if (!provider) provider = new ValhallaProvider();
  return provider;
}

export function setRoutingProvider(p: RoutingProvider) {
  provider = p;
}

export type { RoutingProvider } from './provider';
export { RoutingError } from './errors';
