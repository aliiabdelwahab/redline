// Redline Online Private Room Multiplayer Configuration (Supabase Realtime over WSS Port 443)
// Works reliably across 4G/5G mobile data (CGNAT), home Wi-Fi, symmetric NAT, Web/PWA, and Electron PC.
// Solo mode never touches the network and stays 100% offline.

export const SUPABASE_URL = 'https://ijlcrmfxxlwwscwvmopn.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_z2gUohZwIbWZdhk6HUf98g_3K2zjEro';
export const SUPABASE_REALTIME_WS_URL = 'wss://ijlcrmfxxlwwscwvmopn.supabase.co/realtime/v1/websocket';

export const MP_ROOM_PREFIX = 'redline-room-';
export const MP_MAX_PLAYERS = 8;
