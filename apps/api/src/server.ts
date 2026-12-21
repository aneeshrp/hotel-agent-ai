import { createApp } from './app.js';
import { createPool, readDatabaseUrl } from './db/connection.js';

const port = Number(process.env.PORT ?? 3000);
const pool = createPool(readDatabaseUrl('DATABASE_URL'));

createApp({ pool }).listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});
