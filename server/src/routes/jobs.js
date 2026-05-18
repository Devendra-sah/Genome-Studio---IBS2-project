import { getJob, listJobs } from '../services/jobsRepo.js';

export function registerJobRoutes(app) {
  app.get('/api/jobs', async (req, res) => {
    const limit = Number(req.query.limit || 12);
    const jobs = await listJobs(limit);
    res.json({ jobs });
  });

  app.get('/api/jobs/:id', async (req, res) => {
    const job = await getJob(req.params.id);
    if (!job) {
      res.status(404).json({ message: 'Job not found' });
      return;
    }
    res.json({ job });
  });
}
