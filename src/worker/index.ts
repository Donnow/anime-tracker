import { Hono } from 'hono';
import { jsonPrivate, methodNotAllowed } from './http.ts';
import { progressRoutes } from './progress.ts';
import { serveSchedule } from './schedule.ts';
import type { Env } from './types.ts';

const app = new Hono<{ Bindings: Env }>();

app.on(['GET', 'HEAD'], '/api/schedule', serveSchedule);
app.all('/api/schedule', () => methodNotAllowed('GET, HEAD'));

app.route('/api/progress', progressRoutes);

app.notFound(() => jsonPrivate({ error: 'not_found' }, 404));

export default app;
