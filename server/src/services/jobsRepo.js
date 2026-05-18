import { randomUUID } from 'crypto';
import { pool } from '../db.js';

const memoryJobs = [];

export async function saveJob(job) {
  const record = { id: job.id || randomUUID(), createdAt: new Date().toISOString(), ...job };
  memoryJobs.unshift(record);
  memoryJobs.splice(100);

  if (!pool) return record;

  try {
    await pool.query(
      `INSERT INTO analyses (id, input_name, input_kind, k, correction_algo, max_records, summary, graph, record_preview, original_sequence, corrected_sequence)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10,$11)`,
      [
        record.id,
        record.inputName,
        record.inputKind,
        record.k,
        record.correctionAlgo,
        record.maxRecords,
        JSON.stringify(record.summary),
        JSON.stringify(record.graph),
        JSON.stringify(record.recordPreview),
        record.originalSequence ?? null,
        record.correctedSequence ?? null
      ]
    );
  } catch {
    // keep the app usable even when Postgres is offline
  }

  return record;
}

export async function listJobs(limit = 12) {
  if (pool) {
    try {
      const { rows } = await pool.query('SELECT * FROM analyses ORDER BY created_at DESC LIMIT $1', [limit]);
      return rows;
    } catch {
      // fall back to memory cache
    }
  }
  return memoryJobs.slice(0, limit);
}

export async function getJob(id) {
  if (pool) {
    try {
      const { rows } = await pool.query('SELECT * FROM analyses WHERE id = $1', [id]);
      if (rows[0]) return rows[0];
    } catch {
      // fall back to memory cache
    }
  }
  return memoryJobs.find((job) => job.id === id) || null;
}
