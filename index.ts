// Modules
import fs from "fs";
import path from "path";
import { generateObject, generateText } from "ai";
import { google } from "@ai-sdk/google";
import { z } from "zod";

// SCHEMA : ContractSchema
const contractSchema = z.object({
    contractTitle: z.string(),
    effectiveDate: z.string(),
    expirationDate: z.string(),
    parties: z.array(
        z.object({
            role: z.string(),
            name: z.string(),
            address: z.string(),
        })
    ),
    governingLaw: z.string(),
    paymentTerms: z.string(),
    obligations: z.array(
        z.object({
            party: z.string(),
            obligation: z.string(),
        })
    ),
    clauses: z.array(
        z.object({
            terminationClause: z.boolean(),
            terminationClauseStatement: z.string(),
            confidentialityClause: z.boolean(),
            confidentialityClauseStatement: z.string(),
        })
    ),
    signatories: z.array(
        z.object({
            name: z.string(),
            role: z.string(),
            dateSigned: z.string(),
        })
    ),
});

// HELPER : Extraction
const handleExtractionfromPDF = async (pdfFilePath: string) => {
    if (!fs.existsSync(pdfFilePath)) {
        throw new Error(`FILE NOT FOUND at ${pdfFilePath}`);
    }

    const fileBuffer = fs.readFileSync(pdfFilePath);
    const base64Data = fileBuffer.toString("base64");
    const dataUrl = `data:application/pdf;base64,${base64Data}`;

    const model = google("gemini-2.5-pro");

    const { object: extracted } = await generateObject({
        model,
        schema: contractSchema,
        messages: [
            {
                role: "system",
                content: `
                    You are an AI assistant specialized in **Contract Analysis**.  
                    Your task is to extract contract details **strictly in JSON format** according to the provided schema.  

                    IMPORTANT RULES:  
                        1. Follow the schema exactly — do not invent extra fields.  
                        2. If information is missing, return null or an empty string.  
                        3. Always preserve formatting for dates, numbers, and currency if present.  
                        4. Do not summarize or explain; only extract.
                `,
            },
            {
                role: "user",
                content: [
                    { type: "file", data: dataUrl, mediaType: "application/pdf" },
                    { type: "text", text: "Here is the attached contract PDF file to extract from." },
                ],
            },
        ],
    });

    return extracted;
};

// FUNCTION : Analyze contract based on provided instructions
const handleContractOpinions = async (pdfFilePath: string, instructionText: string) => {
    if (!fs.existsSync(pdfFilePath)) {
        throw new Error(`FILE NOT FOUND at ${pdfFilePath}`);
    }

    const fileBuffer = fs.readFileSync(pdfFilePath);
    const base64Data = fileBuffer.toString("base64");
    const dataUrl = `data:application/pdf;base64,${base64Data}`;

    // Instruction parse
    const instructions = instructionText
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

    const formattedInstructions = instructions
        .map((i, idx) => `${idx + 1}. ${i}`)
        .join("\n");

    const model = google("gemini-2.5-pro");

    const { text: extractedOpinions } = await generateText({
        model,
        messages: [
            {
                role: "system",
                content: `
                    You are a senior contract analyst. 
                    Your task is to carefully analyze the contract text and generate insights **only** in clear, professional free-text format.

                    STRICT RESPONSE RULES:
                        - Do NOT include any acknowledgments, disclaimers, or phrases like "As an AI model…" or "Sure, here’s the analysis".
                        - Address each instruction in the order provided.
                        - Use **structured formatting**: markdown, bullet points, numbered lists, and subheadings where appropriate.
                        - Keep insights concise, actionable, and easy to scan.
                        - Highlight potential issues, risks, and red flags explicitly.

                    For each instruction, provide:
                        - A short **summary line** (bolded).
                        - Supporting details in **bullets or numbered lists**.
                        - Examples or clause references (if identifiable from the text).

                    Instructions to follow:
                    ${formattedInstructions}
                `,
            },
            {
                role: "user",
                content: [
                    { type: "file", data: dataUrl, mediaType: "application/pdf" },
                    { type: "text", text: "Here is the attached contract PDF file for analysis." },
                ],
            },
        ],
    });

    return extractedOpinions;
};

// HELPER : Loader
const showLoader = (message: string) => {
    const frames = ["⏳", "⌛"];
    let i = 0;
    const interval = setInterval(() => {
        process.stdout.write(`\r${frames[i]} ${message}   `);
        i = (i + 1) % frames.length;
    }, 300);

    return () => clearInterval(interval);
};

// RUNNER
const main = async () => {
    const PDFPATH = "./contracts/GPT_CONTRACT_SAMPLE.pdf";
    console.log(`📂 READING PDF FROM: ${path.resolve(__dirname, PDFPATH)}\n`);

    // FACTS
    console.log("========== 📑 CONTRACT FACTS EXTRACTION ==========");
    const stopFactsLoader = showLoader("Extracting structured contract details...");
    const contractJSON = await handleExtractionfromPDF(PDFPATH);
    stopFactsLoader();
    console.log("\n✅ EXTRACTED CONTRACT JSON:\n", JSON.stringify(contractJSON, null, 2));

    // USER INPUT (string instructions)
    const analysisInstructions = `Analyze and summarize all critical risks.Identify financial liabilities and payment obligations.Detect and explain any harsh payment terms.Review the termination clause for risks or red flags.Assess the confidentiality clause and possible concerns.
    `;

    // OPINIONS
    console.log("\n========== 🧠 CONTRACT OPINIONS & ANALYSIS ==========");
    const stopOpinionsLoader = showLoader("Analyzing contract based on instructions...");
    const opinionsText = await handleContractOpinions(PDFPATH, analysisInstructions);
    stopOpinionsLoader();
    console.log("\n📝 CONTRACT OPINIONS:\n", opinionsText);
};

// ERROR HANDLER
main().catch(console.error);
