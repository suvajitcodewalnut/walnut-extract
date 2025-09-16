// Modules
import fs from "fs";
import path from "path";
import pdf from "pdf-parse";
import { generateObject, generateText } from "ai";
import { google } from "@ai-sdk/google";
import { z } from "zod";


// FACTS : ContractSchema
const contractSchema = z.object({
    contractTitle: z.string(),
    effectiveDate: z.string(),
    terminationDate: z.string(),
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

// OPINIONS : OpinionSchema
const opinionsSchema = z.object({
    criticalRisks: z.object({
        exists: z.boolean(),
        details: z.string(),
    }),
    financialLiabilities: z.object({
        exists: z.boolean(),
        details: z.string(),
    }),
    harshPaymentTerms: z.object({
        exists: z.boolean(),
        details: z.string(),
    }),
    terminationClause: z.object({
        exists: z.boolean(),
        details: z.string(),
    }),
    confidentialityClause: z.object({
        exists: z.boolean(),
        details: z.string(),
    }),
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

//  HELPER : Extract contract JSON from PDF text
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


// FUNCTION : Analysis contract based on provided instructions
const handleContractOpinions = async (pdfText: string, instructions: string[]) => {
    const model = google("gemini-2.5-pro");

    const prompt = `
    You are a contract analysis expert.
    You will provide insights strictly in JSON format that aligns with the following schema:
    ${opinionsSchema}

    Instructions to follow:
    ${instructions.map((i, idx) => `${idx + 1}. ${i}`).join("\n")}

    Ensure each section includes:
    - A boolean field ("exists") indicating if such risk/obligation is present.
    - A "details" field with a structured free-text summary (using markdown, lists, and pointers).

    Contract text:
    ${pdfText}
    `;

    const { object: extractedOpinions } = await generateObject({
        model,
        schema: opinionsSchema,
        prompt,
    });

    return extractedOpinions;
};

// RUNNER
async function main() {
    const PDFPATH = "./contracts/GPT_CONTRACT_SAMPLE.pdf";
    console.log(`📂 READING PDF FROM: ${path.resolve(__dirname, PDFPATH)}`);
    const pdfText = await handleDataExtraction(PDFPATH);

    // FACTS
    const contractJSON = await handleExtractionfromPDF(pdfText);
    console.log("✅ EXTRACTED CONTRACT JSON (Facts):\n", JSON.stringify(contractJSON, null, 2));

    // INSTRUCTIONS
    const analysisInstructions = [
        "Analyze and summarize all critical risks.",
        "Identify financial liabilities and payment obligations.",
        "Detect and explain any harsh payment terms.",
        "Review the termination clause for risks or red flags.",
        "Assess the confidentiality clause and possible concerns.",
    ];

    // OPINIONS
    const opinionsJSON = await handleContractOpinions(pdfText, analysisInstructions);
    console.log("\n🧠 CONTRACT OPINIONS (Analysis):\n", JSON.stringify(opinionsJSON, null, 2));
}

main().catch(console.error);
