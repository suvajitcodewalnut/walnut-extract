// index.ts

import fs from 'fs';
import path from 'path';
import axios from 'axios';
import FormData from 'form-data';
import inquirer from 'inquirer';
import ora from 'ora';
import dotenv from 'dotenv';
import { google } from '@ai-sdk/google';
import { generateText } from 'ai';

dotenv.config();

// Environment variables
const UNSTRACT_KEY = process.env.UNSTRACT_KEY!;
const LLM_WHISPERER_BASE =
    process.env.LLM_WHISPERER_BASE ||
    'https://llmwhisperer-api.us-central.unstract.com/api/v2';
// const GEMINI_API_KEY = process.env.GEMINI_API_KEY; 
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'models/gemini-2.5-pro';
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS || '3000', 10);
const POLL_TIMEOUT_MS = parseInt(process.env.POLL_TIMEOUT_MS || '300000', 10);

if (!UNSTRACT_KEY) throw new Error('UNSTRACT_KEY is required in .env');

// ---------- HELPERS ----------

// Sanitize whisper_hash to be safe as filename (Windows/Unix)
const sanitizeFilename = (name: string) => name.replace(/[^a-z0-9_\-]/gi, '_');

// Ensure outputs folder exists
const ensureOutputsFolder = () => {
    const outputsFolder = path.join(process.cwd(), 'extraction');
    if (!fs.existsSync(outputsFolder)) fs.mkdirSync(outputsFolder, { recursive: true });
    return outputsFolder;
};

// Find PDFs in current folder or accept a specific path
const findPdfFiles = (folderPath: string) => {
    const files = fs.readdirSync(folderPath);
    return files
        .filter((f) => f.toLowerCase().endsWith('.pdf'))
        .map((f) => path.join(folderPath, f));
};

// Upload PDF to LLMWhisperer and get whisper_hash
const uploadToWhisper = async (pdfPath: string) => {
    const url = `${LLM_WHISPERER_BASE}/whisper?mode=native_text&output_mode=layout_preserving`;
    const form = new FormData();
    form.append('file', fs.createReadStream(pdfPath), {
        filename: path.basename(pdfPath),
        contentType: 'application/pdf',
    });

    const headers = { 'unstract-key': UNSTRACT_KEY, ...form.getHeaders() };
    const resp = await axios.post(url, form, {
        headers,
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
    });
    if (resp.status !== 202)
        throw new Error('Whisper upload failed: ' + JSON.stringify(resp.data));
    return resp.data.whisper_hash;
};

// Poll whisper status until processed
const pollWhisperStatus = async (whisper_hash: string) => {
    const spinner = ora(`Polling LLMWhisperer for ${whisper_hash}`).start();
    const start = Date.now();

    while (true) {
        if (Date.now() - start > POLL_TIMEOUT_MS) {
            spinner.fail('Whisper processing timed out');
            throw new Error('Timeout waiting for LLMWhisperer');
        }

        const resp = await axios.get(`${LLM_WHISPERER_BASE}/whisper-status`, {
            headers: { 'unstract-key': UNSTRACT_KEY },
            params: { whisper_hash },
        });

        const status = resp.data.status;
        spinner.text = `Status: ${status}`;

        if (status === 'processed') {
            spinner.succeed('Whisper processed successfully.');
            return;
        } else if (status === 'error') {
            spinner.fail('Whisper reported error: ' + JSON.stringify(resp.data));
            throw new Error('Whisper error');
        }

        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
};

// Retrieve extracted text from Whisper
const retrieveWhisperText = async (whisper_hash: string, outputsFolder: string) => {
    const safeHash = sanitizeFilename(whisper_hash);
    const spinner = ora('Retrieving extracted text...').start();
    const resp = await axios.get(`${LLM_WHISPERER_BASE}/whisper-retrieve`, {
        headers: { 'unstract-key': UNSTRACT_KEY },
        params: { whisper_hash, text_only: true },
        responseType: 'text',
    });

    if (resp.status !== 200) {
        spinner.fail('Failed to retrieve whisper text');
        throw new Error('Whisper retrieve failed');
    }

    spinner.succeed('Text retrieved successfully.');
    const extractedText = resp.data;
    const extractedFile = path.join(outputsFolder, `extracted_${safeHash}.txt`);
    fs.writeFileSync(extractedFile, extractedText, 'utf8');
    return { extractedText, safeHash, extractedFile };
};

// Ask user for a custom analysis prompt (simple CLI input)
const getUserPrompt = async () => {
    const answers = await inquirer.prompt([
        {
            type: 'input',
            name: 'prompt',
            message:
                '🧠 Enter your analysis prompt (describe what you want to analyze about this contract):',
        },
    ]);
    return answers.prompt.trim();
};

// Call Gemini API with extracted text + user prompt
const analyzeWithGemini = async (extractedText: string, userPrompt: string) => {
    const model = google(GEMINI_MODEL);
    const { text: result } = await generateText({
        model,
        messages: [
            {
                role: 'system',
                content:
                    `
                    You are an expert contract analysis assistant. Your task is to analyze the provided contract text objectively and generate structured, concise insights based strictly on the user's instructions.

                    Guidelines:
                        - Do NOT acknowledge, restate, or reference the users prompt or instructions in your output.
                        - Focus entirely on delivering the requested analysis.
                        - Present findings clearly and in a professional tone, suitable for legal and business contexts.
                        - If relevant, organize responses under headings or bullet points for readability.
                        - Avoid speculation, assumptions, or generic summaries — rely only on the provided contract content.
                    `,
            },
            {
                role: 'user',
                content: `User prompt: ${userPrompt}\n\nContract text:\n${extractedText}`,
            },
        ],
    });

    return result;
};

// ---------- RUNNER ----------
const main = async () => {
    const folder = path.join(process.cwd(), 'contracts');
    if (!fs.existsSync(folder)) throw new Error(`Folder not found: ${folder}`);
    const pdfFiles = findPdfFiles(folder);
    if (pdfFiles.length === 0) throw new Error('No PDFs found in contracts folder.');

    const outputsFolder = ensureOutputsFolder();

    for (const pdfPath of pdfFiles) {
        console.log(`\n📄 Processing: ${path.basename(pdfPath)}\n`);

        // Upload & extract
        const whisper_hash = await uploadToWhisper(pdfPath);
        await pollWhisperStatus(whisper_hash);
        const { extractedText, safeHash, extractedFile } = await retrieveWhisperText(
            whisper_hash,
            outputsFolder
        );

        console.log(`\n✅ Extracted text saved: ${extractedFile}`);

        // Get custom prompt
        const userPrompt = await getUserPrompt();
        console.log('\n🧠 Running Gemini analysis...');
        const spinner = ora('Analyzing...').start();
        const analysis = await analyzeWithGemini(extractedText, userPrompt);
        spinner.succeed('Analysis complete');

        // Show output
        console.log(`\n===== ANALYSIS OUTPUT =====\n${analysis}\n===========================\n`);

        // Save analysis
        const analysisFile = path.join(outputsFolder, `analysis_${safeHash}.txt`);
        fs.writeFileSync(analysisFile, analysis, 'utf8');
        console.log(`Analysis saved to: ${analysisFile}\n`);
    }
};

main().catch((err) => {
    console.error('\n❌ Error:', err.message || err);
    process.exit(1);
});
