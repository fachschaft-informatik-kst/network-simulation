// Java FILIUS' own hardware icons (GPL, src/main/resources/gfx/hardware),
// so that teachers recognise their worksheets (plan §7.1).

import cloud from '../assets/hardware/cloud.png';
import gateway from '../assets/hardware/gateway.png';
import laptop from '../assets/hardware/laptop.png';
import modem from '../assets/hardware/modem.png';
import router from '../assets/hardware/router.png';
import server from '../assets/hardware/server.png';
import networkSwitch from '../assets/hardware/switch.png';
import type { IconName } from './layout.js';

export const ICON_URLS: Readonly<Record<IconName, string>> = { cloud, gateway, laptop, modem, router, server, switch: networkSwitch };
