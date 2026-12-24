import { serve } from './server.js';
const port = Number(process.env.PORT) || 3000;
await serve(port);
console.log(`http://localhost:${port}` + (process.env.DATABASE_URL ? '' : '  (no DATABASE_URL: the leaderboard is off)'));
