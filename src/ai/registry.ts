import type { AiCapability, GenerationProvider } from './types';

// Providers register here once integrated (each needs the owner's OK before a paid API is connected).
const providers: GenerationProvider[] = [];

export function registerProvider(p: GenerationProvider) {
  if (!providers.some((x) => x.id === p.id)) providers.push(p);
}

export function listProviders(): GenerationProvider[] {
  return [...providers];
}

export function providerFor(cap: AiCapability): GenerationProvider | undefined {
  return providers.find((p) => p.isReady() && p.capabilities.includes(cap));
}
