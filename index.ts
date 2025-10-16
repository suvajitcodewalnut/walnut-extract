// Modules
import fs from "fs";
import path from "path";
import { generateObject, generateText } from "ai";
import { google } from "@ai-sdk/google";
import { z } from "zod";
import { CONTRACT_FACTS_PROMPT } from "./prompts/facts.prompt";
import { CONTRACT_OPINION_PROMPT } from "./prompts/opinions.prompt";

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
                content: CONTRACT_FACTS_PROMPT,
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
                content: `${CONTRACT_OPINION_PROMPT} ${formattedInstructions}`,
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
    const frames = ["⏳", "⌛", "⏳"];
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
    const analysisInstructions = `Analyze and summarize all critical risks.Identify financial liabilities and payment obligations.Detect and explain any harsh payment terms.Review the termination clause for risks or red flags.Assess the confidentiality clause and possible concerns. If the termination clause is less than 15days, mark it as red flag.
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
