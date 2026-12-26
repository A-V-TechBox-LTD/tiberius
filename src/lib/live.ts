// Open "live" connections (Server-Sent Events), kept on globalThis, which every bundle in the process shares, so
// instrumentation's shutdown handler and the device hub reach the streams the routes opened.
// - clients: one /api/live stream per browser. Signed in, it also gets every device change and the user's theme.
// - kiosks: one /api/kiosk/<token>/events stream per wall screen, with only what its dashboard shows.
interface LiveClient { send: (chunk: string) => void; userId: number | null }   // userId: who is signed in
// told: integration → whether the screen was told that it isn't answering
export interface KioskClient { dashboardId: number; devices: Set<string>; peopleMap: boolean; plan: boolean; graphs: Set<string>; told: Map<number, boolean>; send: (chunk: string) => void }
interface LiveState { clients: Set<LiveClient>; kiosks: Set<KioskClient>; stopping: boolean }

const g = globalThis as { __webappLive?: LiveState };
export const live: LiveState = (g.__webappLive ??= { clients: new Set(), kiosks: new Set(), stopping: false });
live.kiosks ??= new Set();

export const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

// The process is about to stop (Docker sends SIGTERM when the container is replaced): tell every open page, so it
// shows the update screen. This announcement is the only thing that ever shows that screen.
export function announceShutdown() {
  live.stopping = true;
  for (const c of live.clients) c.send("event: stopping\ndata: {}\n\n");
}

// The pages of everyone signed in: what changed
export function sendToSignedIn(event: string, data: unknown) {
  const chunk = sse(event, data);
  for (const c of live.clients) if (c.userId !== null) c.send(chunk);
}

// The pages of one user, on every browser they are signed in on
export function sendToUser(userId: number, event: string, data: unknown) {
  const chunk = sse(event, data);
  for (const c of live.clients) if (c.userId === userId) c.send(chunk);
}

// A floorplan was made, saved or deleted: the wall screens that show one read it again, and so do the pages of who is signed in (from: the
// page it was changed on)
export function floorplanChanged(from?: string) {
  sendToSignedIn("floorplan", { from: from ?? null });
  for (const k of live.kiosks) if (k.plan) k.send(sse("layout", {}));
}

// A dashboard was saved or removed: its wall screens read it again
export function dashboardChanged(dashboardId: number) {
  for (const k of live.kiosks) if (k.dashboardId === dashboardId) k.send(sse("layout", {}));
}
