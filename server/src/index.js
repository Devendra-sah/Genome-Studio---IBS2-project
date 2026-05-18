import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { ensureSchema } from './db.js';
import { registerAnalysisRoutes } from './routes/analysis.js';
import { registerJobRoutes } from './routes/jobs.js';

const app = express();
const port = Number(process.env.PORT || 4000);

app.use(cors());
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ extended: true, limit: '8mb' }));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'genomeec-server' });
});

registerAnalysisRoutes(app);
registerJobRoutes(app);

const start = async () => {
  await ensureSchema().catch(() => undefined);
  app.listen(port, () => {
    console.log(`GenomeEC server listening on port ${port}`);
  });
};

start();
