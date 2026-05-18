import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..', '..', '..');
const scriptPath = path.resolve(projectRoot, 'python', 'analyze_sequence.py');

export function runGenomeAnalysis({ inputFile, k, correctionAlgo, maxRecords }) {
  const pythonExe = process.env.PYTHON_EXECUTABLE || process.env.PYTHON || 'python';

  return new Promise((resolve, reject) => {
    const args = [scriptPath, '--input', inputFile, '--k', String(k), '--correction-algo', correctionAlgo, '--max-records', String(maxRecords)];
    const child = spawn(pythonExe, args, { cwd: projectRoot, shell: false });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr || stdout || `Python analysis failed with code ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(new Error(`Failed to parse analysis output: ${error.message}\n${stdout}\n${stderr}`));
      }
    });
  });
}
