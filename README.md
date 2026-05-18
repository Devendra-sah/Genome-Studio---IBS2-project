# Genome Studio
**AI-Powered Genome Intelligence Platform**

Genome Studio is a state-of-the-art full-stack platform designed to bridge the gap between raw sequenced reads and perfectly mapped genomes. Built initially for the IBS2 genome pipeline, this application provides an automated error correction workflow using advanced k-mer analysis and de Bruijn graph structures.

The application features a deeply polished, premium UI aesthetic with interactive tools designed to accelerate your genome analysis workflow.

---

## 🌟 Key Features

1. **Sequence Analyzer:** 
   Upload your raw FASTA/FASTQ reads or paste DNA sequences directly. The engine calculates a sequence credibility score based on k-mer distribution, identifying anomalies in real-time.
2. **Interactive De Bruijn Graphs:** 
   Visualize the hidden graph structures of your DNA sequences. The frontend leverages `cytoscape.js` to render beautiful network topologies representing overlap paths and error branches.
3. **Error Diagnostics:** 
   Compare current anomalies against a baseline of normal reads. Receive a curated, severity-graded issue log pinpointing exactly where and why sequencing errors likely occurred.
4. **Sequence Comparison (Diff Viewer):** 
   View side-by-side diffs of your original corrupted reads versus the AI-corrected outputs, beautifully highlighted to show exact nucleotide mutations.

---

## 🏗️ Architecture

The project employs a modern three-tier architecture:

- **Frontend (Client):** A React + Vite SPA (Single Page Application) styled with Tailwind CSS. It features a collapsible sidebar, a sleek responsive layout with full Dark/Light mode support, and seamless interactive tabs.
- **Backend (Server):** A Node.js / Express API that orchestrates analysis requests. It provides asynchronous job history tracking, persisting records to a PostgreSQL database with automatic graceful fallbacks to in-memory caching if a database is unavailable.
- **Analysis Engine (Python):** The core computational engine located in `web/python/`. It utilizes algorithms written in Python (relying on `biopython`, `numpy`, `pandas`, and `scikit-learn`) to execute the heavy lifting of k-mer counting, threshold estimation, and De Bruijn graph construction.

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** (v18+ recommended)
- **Python** (v3.8+ recommended)
- **PostgreSQL / Docker** (Optional, for persistent job history storage)

### 1. Environment Setup

First, navigate to the `web` directory (if you aren't already there):

```bash
cd web
```

Copy the example environment variables to create your own configuration:

```bash
cp .env.example .env
```

Open the `.env` file and ensure the `PYTHON_EXECUTABLE` variable accurately points to your local Python executable (or your virtual environment's executable, e.g., `../.venv/Scripts/python.exe`).

### 2. Python Dependencies

The core engine relies on several scientific Python libraries. Ensure you have them installed (ideally in a virtual environment):

```bash
pip install biopython numpy pandas scikit-learn scipy
```

*(Note: The exact dependencies can be found in the root `requirements.txt` if available).*

### 3. Node Dependencies

Install the required Node packages concurrently for both the client and server workspaces:

```bash
npm install
```

### 4. Database (Optional)

If you want your analysis history to persist across server restarts, start the PostgreSQL database via Docker:

```bash
docker-compose up -d
```
*Note: If Docker is not running, the application will automatically fallback to in-memory storage, meaning you can still use the app perfectly fine without a database!*

---

## 🖥️ Running the Application

You can start both the backend server and the frontend React application simultaneously using a single command:

```bash
npm run dev
```

The terminal will launch both services:
- **Frontend Dashboard:** [http://localhost:5173](http://localhost:5173)
- **Backend API:** [http://localhost:4000](http://localhost:4000)

---

## 📖 How to Use

**Three Simple Steps:**
1. **Upload Data:** Navigate to the **Analyzer** tab and upload your `.fasta` / `.fastq` file or paste a raw sequence string. Adjust the `K-mer length` and `Correction Algorithm` settings as needed.
2. **Run Diagnostics:** Click **Start Analysis**. The backend will bridge to the Python engine, producing a sequence credibility score and an AI-driven breakdown of technical strengths and errors.
3. **View Results:** Use the **Graph & Diagnostics** tab to inspect the graphical evidence of the error, and the **Comparison** tab to evaluate the corrected output sequence side-by-side with the original.

---

## 🛠️ Built With

- **UI / Frontend:** React, Vite, Tailwind CSS, Cytoscape.js
- **API / Backend:** Node.js, Express, `pg` (node-postgres)
- **Core Engine:** Python, Biopython, Numpy, Scikit-Learn
- **Design System:** Custom minimalist UI taking inspiration from modern intelligent SAAS suites (like Shadcn & SkillBridge).

---
*© 2026 Genome Studio.*
