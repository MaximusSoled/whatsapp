import { UazapiProvider } from './uazapi.provider.js';
import { MetaCloudProvider } from './meta-cloud.provider.js';
import { EvolutionProvider } from './evolution.provider.js';
import type { WhatsAppProvider } from './whatsapp-provider.interface.js';

const uazapi = new UazapiProvider();
const meta = new MetaCloudProvider();
const evolution = new EvolutionProvider();

export function getProvider(type: 'uazapi' | 'meta_cloud' | 'evolution'): WhatsAppProvider {
  if (type === 'meta_cloud') return meta;
  if (type === 'evolution') return evolution;
  return uazapi;
}
