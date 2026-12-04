import { UazapiProvider } from './uazapi.provider.js';
import { MetaCloudProvider } from './meta-cloud.provider.js';
import type { WhatsAppProvider } from './whatsapp-provider.interface.js';

const uazapi = new UazapiProvider();
const meta = new MetaCloudProvider();

export function getProvider(type: 'uazapi' | 'meta_cloud'): WhatsAppProvider {
  return type === 'meta_cloud' ? meta : uazapi;
}
