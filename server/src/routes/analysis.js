import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import multer from 'multer';
import { fileURLToPath } from 'url';
import { runGenomeAnalysis } from '../services/pythonBridge.js';
import { saveJob } from '../services/jobsRepo.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const storageDir = path.resolve(__dirname, '..', '..', 'storage', 'uploads');
const upload = multer({ storage: multer.memoryStorage() });

async function ensureStorageDir() {
  await fs.mkdir(storageDir, { recursive: true });
}

async function writeInputFile({ file, sequence, sequenceName }) {
  await ensureStorageDir();
  const jobId = randomUUID();
  const isUpload = Boolean(file);
  const baseName = sequenceName?.trim() || (isUpload ? path.parse(file.originalname).name : 'pasted_sequence');
  const ext = isUpload ? path.extname(file.originalname).toLowerCase() : '.fasta';
  const safeExt = ['.fastq', '.fq', '.fasta', '.fa', '.fna'].includes(ext) ? ext : '.fasta';
  const inputPath = path.join(storageDir, `${jobId}_${baseName}${safeExt}`);

  if (file) {
    await fs.writeFile(inputPath, file.buffer);
    return { inputPath, inputKind: 'file', inputName: file.originalname, jobId };
  }

  const normalized = (sequence || '').replace(/\s+/g, '').toUpperCase();
  const fasta = `>${baseName || 'typed_sequence'}\n${normalized.match(/.{1,80}/g)?.join('\n') || ''}\n`;
  await fs.writeFile(inputPath, fasta, 'utf8');
  return { inputPath, inputKind: 'sequence', inputName: `${baseName || 'typed_sequence'}.fasta`, jobId };
}

export function registerAnalysisRoutes(app) {
  app.post('/api/analyze', upload.single('sequenceFile'), async (req, res) => {
    try {
      const sequence = req.body.sequence || '';
      const sequenceName = req.body.sequenceName || '';
      const correctionAlgo = req.body.correctionAlgo || 'kmer';
      const k = Number(req.body.k || 21);
      const maxRecords = Number(req.body.maxRecords || 100);

      if (!sequence.trim() && !req.file) {
        res.status(400).json({ message: 'Provide a genome sequence or upload a FASTA/FASTQ file.' });
        return;
      }

      const { inputPath, inputKind, inputName, jobId } = await writeInputFile({ file: req.file, sequence, sequenceName });
      const result = await runGenomeAnalysis({ inputFile: inputPath, k, correctionAlgo, maxRecords });

      const job = await saveJob({
        id: jobId,
        inputName,
        inputKind,
        k,
        correctionAlgo,
        maxRecords,
        summary: result.summary,
        graph: result.graph,
        recordPreview: result.records?.slice(0, 6) || [],
        originalSequence: result.primaryRecord?.original || null,
        correctedSequence: result.primaryRecord?.corrected || null
      });

      res.json({ job, result });
    } catch (error) {
      res.status(500).json({ message: error.message });
    }
  });
}
