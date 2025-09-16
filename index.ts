// Modules
import fs from "fs";
import path from "path";
import pdf from "pdf-parse";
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
    terminationClause: z.string(),
    confidentialityClause: z.string(),
    signatories: z.array(
        z.object({
            name: z.string(),
            role: z.string(),
            dateSigned: z.string(),
        })
    ),
});



// HELPER : PDF to text converter
const handleDataExtraction = async (pdfPath: string): Promise<string> => {
    if (!fs.existsSync(pdfPath)) {
        throw new Error(`FILE NOT FOUND at ${pdfPath}`);
    }
    const pdfBuffer = fs.readFileSync(pdfPath);
    const data = await pdf(pdfBuffer);
    return data.text;
};

// HELPER : Extract contract JSON 
const handleExtractionfromPDF = async (pdfText: string) => {
    const model = google("gemini-2.5-pro");

    const { object: extracted } = await generateObject({
        model,
        schema: contractSchema,
        prompt: `
      You are an AI assistant that extracts contract details in JSON format.
      Extract all contract details strictly according to the schema provided.
      
      Contract text:
      ${pdfText}
    `,
    });

    return extracted;
};


// FUNCTION : Analyze contract based on provided instructions 
const handleContractOpinions = async (pdfText: string, instructions: string[]) => {
    const model = google("gemini-2.5-pro");

    const prompt = `
    You are a contract analysis expert.
    You must analyze the contract text and follow the instructions provided below.
    For each instruction, provide a detailed free-text analysis.
    Use markdown, bullet points, lists, and clear formatting where appropriate.
    
    Instructions to follow:
    ${instructions.map((i, idx) => `${idx + 1}. ${i}`).join("\n")}

    Contract text:
    ${pdfText}
    `;

    const { text: extractedOpinions } = await generateText({
        model,
        prompt,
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
async function main() {
    const PDFPATH = "./contracts/GPT_CONTRACT_SAMPLE.pdf";
    console.log(`📂 READING PDF FROM: ${path.resolve(__dirname, PDFPATH)}\n`);

    // Extract Text
    const pdfText = await handleDataExtraction(PDFPATH);

    // FACTS 
    console.log("========== 📑 CONTRACT FACTS EXTRACTION ==========");
    const stopFactsLoader = showLoader("Extracting structured contract details...");
    const contractJSON = await handleExtractionfromPDF(pdfText);
    stopFactsLoader();
    console.log("\n✅ EXTRACTED CONTRACT JSON:\n", JSON.stringify(contractJSON, null, 2));

    // INSTRUCTIONS
    const analysisInstructions = [
        "Analyze and summarize all critical risks.",
        "Identify financial liabilities and payment obligations.",
        "Detect and explain any harsh payment terms.",
        "Review the termination clause for risks or red flags.",
        "Assess the confidentiality clause and possible concerns.",
    ];

    // OPINIONS 
    console.log("\n========== 🧠 CONTRACT OPINIONS & ANALYSIS ==========");
    const stopOpinionsLoader = showLoader("Analyzing contract based on instructions...");
    const opinionsText = await handleContractOpinions(pdfText, analysisInstructions);
    stopOpinionsLoader();
    console.log("\n📝 CONTRACT OPINIONS:\n", opinionsText);
}

main().catch(console.error);
