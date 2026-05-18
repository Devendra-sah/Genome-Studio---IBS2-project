const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api';

export async function analyzeGenome(formData) {
  const response = await fetch(`${API_BASE}/analyze`, {
    method: 'POST',
    body: formData,
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.message || 'Analysis request failed');
  }
  return payload;
}

export async function fetchJobs(limit = 8) {
  const response = await fetch(`${API_BASE}/jobs?limit=${limit}`);
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.message || 'Unable to load recent analyses');
  }
  return payload.jobs || [];
}
